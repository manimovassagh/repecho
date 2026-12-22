import { useState } from 'react';
import { buildHevyWorkout, payloadProblems } from '../../shared/hevyPayload';
import type { LoggedSet, Settings, Workout } from '../../shared/types';
import { formatVolume, workoutStats } from '../../shared/workout';
import { ApiError, hevyPostWorkout } from '../lib/api';
import { SetEditor, Spinner } from '../components';
import { Icon, Stats, Switch, useConfirm } from '../ui';

function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return "You're offline. Your workout is kept on this phone; try again when you have signal.";
    if (e.status === 401) return 'Your Hevy connection expired. Reconnect (your workout is kept), then save again.';
    if (e.status === 429) return 'Hevy is rate-limiting right now. Wait a minute and try again.';
    if (e.status === 400) return 'Hevy rejected the workout data. Check the sets above and try again.';
    return `Hevy error (${e.status}). Your workout is kept; please try again.`;
  }
  return 'Something went wrong. Your workout is kept; please try again.';
}

export function Review(props: {
  workout: Workout;
  settings: Settings;
  onBack: () => void;
  onEditSet: (exKey: string, setId: string, patch: Partial<LoggedSet>) => void;
  onDeleteSet: (exKey: string, setId: string) => void;
  onSaved: (hevyId: string | null) => void;
  onDiscard: () => void;
  onReconnect: () => void;
}) {
  const { workout: w, settings } = props;
  const confirm = useConfirm();
  const [title, setTitle] = useState(w.title);
  const [description, setDescription] = useState('');
  const [isPrivate, setPrivate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ text: string; reconnect: boolean } | null>(null);
  const problems = payloadProblems(w);
  const st = workoutStats(w);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const body = buildHevyWorkout(w, { title, description, isPrivate, endTime: new Date() });
      const r = await hevyPostWorkout<{ workout?: { id?: string }[] | { id?: string }; id?: string }>(body);
      const id = Array.isArray(r?.workout) ? r.workout[0]?.id : (r?.workout as { id?: string } | undefined)?.id ?? r?.id ?? null;
      props.onSaved(id ?? null);
    } catch (e) {
      setError({ text: errorText(e), reconnect: e instanceof ApiError && e.status === 401 });
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="screen review">
      <header className="topbar sticky">
        <button className="icon-btn" onClick={props.onBack} aria-label="Back to workout">
          <Icon name="back" size={22} />
        </button>
        <div className="title">
          <b>Review workout</b>
          <small>Nothing is saved until you tap Save</small>
        </div>
        <span className="icon-btn-spacer" />
      </header>

      <Stats
        items={[
          { icon: 'clock', label: 'Duration', value: `${st.minutes} min` },
          { icon: 'stack', label: 'Sets', value: String(st.sets) },
          { icon: 'volume', label: 'Volume', value: formatVolume(st.volume, settings.unit) },
        ]}
      />

      <section className="card form">
        <label className="field">
          <span>Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
        </label>
        <label className="field">
          <span>Notes (optional)</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={1000} placeholder="How did it feel?" />
        </label>
        <Switch label="Private workout" hint="Only you can see it in Hevy" checked={isPrivate} onChange={setPrivate} />
      </section>

      {(() => {
        const open = w.exercises.reduce((n, e) => n + e.sets.filter((s) => s.pending).length, 0);
        return open ? (
          <div className="notice info">
            <Icon name="list" />
            <span>
              {open} planned set{open === 1 ? '' : 's'} not done. {open === 1 ? 'It is' : 'They are'} not saved to Hevy.
            </span>
          </div>
        ) : null;
      })()}

      {w.exercises
        .map((e) => ({ ...e, sets: e.sets.filter((s) => !s.pending) }))
        .filter((e) => e.sets.length)
        .map((e) => (
          <article key={e.key} className="exercise review-ex">
            <div className="ex-head">
              <span className="ex-title">
                <b>{e.title}</b>
              </span>
              <span className="ex-count">{e.sets.length}</span>
            </div>
            <div className="sets">
              {e.sets.map((s) => (
                <SetEditor
                  key={s.id}
                  set={s}
                  exType={e.ex_type}
                  unit={settings.unit}
                  onChange={(p) => props.onEditSet(e.key, s.id, p)}
                  onDelete={() => props.onDeleteSet(e.key, s.id)}
                />
              ))}
            </div>
          </article>
        ))}

      {problems.length > 0 && (
        <div className="notice bad">
          <Icon name="alert" />
          <ul>
            {problems.slice(0, 6).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <div className="notice bad" role="alert">
          <Icon name="alert" />
          <span>{error.text}</span>
          {error.reconnect && (
            <button className="btn quiet small" onClick={props.onReconnect}>
              Reconnect
            </button>
          )}
        </div>
      )}

      <button
        className="btn danger-quiet"
        onClick={async () => {
          if (
            await confirm({
              title: 'Discard this workout?',
              message: 'All sets of this workout will be deleted from this phone. Nothing is saved to Hevy.',
              confirmLabel: 'Discard workout',
              cancelLabel: 'Keep it',
              danger: true,
            })
          )
            props.onDiscard();
        }}
      >
        <Icon name="trash" size={18} /> Discard workout
      </button>

      <footer className="savebar">
        <button className="btn primary big" disabled={saving || problems.length > 0} onClick={save}>
          {saving ? (
            <>
              <Spinner /> Saving…
            </>
          ) : (
            <>
              <Icon name="check" /> Save to Hevy
            </>
          )}
        </button>
      </footer>
    </main>
  );
}
