import { useState } from 'react';
import { buildHevyWorkout, payloadProblems } from '../../shared/hevyPayload';
import type { LoggedSet, Settings, Workout } from '../../shared/types';
import { ApiError, hevyPostWorkout } from '../lib/api';
import { SetEditor, Spinner } from '../components';

function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 0) return "You're offline. Your workout is kept on this phone, try again when you have signal.";
    if (e.status === 401) return 'Your Hevy connection expired. Reconnect (your workout is kept), then save again.';
    if (e.status === 429) return 'Hevy is rate-limiting right now. Wait a minute and try again.';
    if (e.status === 400) return "Hevy rejected the workout data. Check the sets above (weights/reps) and try again.";
    return `Hevy error (${e.status}). Your workout is kept, please try again.`;
  }
  return 'Something went wrong. Your workout is kept, please try again.';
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
  const [title, setTitle] = useState(w.title);
  const [description, setDescription] = useState('');
  const [isPrivate, setPrivate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ text: string; reconnect: boolean } | null>(null);
  const problems = payloadProblems(w);
  const minutes = Math.max(1, Math.round((Date.now() - new Date(w.started_at).getTime()) / 60000));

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
      <header className="bar sticky">
        <button className="ghost" onClick={props.onBack}>
          ‹ Back
        </button>
        <div className="title">
          <b>Review</b>
          <small>{minutes} min</small>
        </div>
        <span />
      </header>

      <label className="field">
        <span>Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
      </label>
      <label className="field">
        <span>Notes (optional)</span>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={1000} />
      </label>
      <label className="toggle">
        <span>Private workout</span>
        <input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} />
      </label>

      {w.exercises
        .filter((e) => e.sets.length)
        .map((e) => (
          <article key={e.key} className="exercise review-ex">
            <div className="ex-head">
              <b>{e.title}</b>
              <small>{e.sets.length} {e.sets.length === 1 ? 'set' : 'sets'}</small>
            </div>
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
          </article>
        ))}

      {problems.length > 0 && (
        <ul className="err small">
          {problems.slice(0, 6).map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {error && (
        <div className="err">
          {error.text}{' '}
          {error.reconnect && (
            <button className="link" onClick={props.onReconnect}>
              Reconnect Hevy
            </button>
          )}
        </div>
      )}

      <div className="stack">
        <button className="btn primary big" disabled={saving || problems.length > 0} onClick={save}>
          {saving ? (
            <>
              <Spinner /> Saving…
            </>
          ) : (
            'Save to Hevy'
          )}
        </button>
        <button
          className="danger ghost"
          onClick={() => {
            if (confirm('Discard this workout? It will not be saved to Hevy.')) props.onDiscard();
          }}
        >
          Discard workout
        </button>
      </div>
    </main>
  );
}
