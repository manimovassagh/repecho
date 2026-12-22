import { useEffect, useState } from 'react';
import type { ExerciseTemplate, LoggedSet, Settings, Workout } from '../../shared/types';
import { shortTitle, totalSets } from '../../shared/workout';
import { ExercisePicker, MicButton, SetEditor, SetLine, TextCommand } from '../components';
import { Icon, useConfirm } from '../ui';

function useElapsed(since: string) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function WorkoutView(props: {
  workout: Workout;
  settings: Settings;
  templates: ExerciseTemplate[];
  busy: boolean;
  feedback: { text: string; ok: boolean; heard?: string; n: number } | null;
  canUndo: boolean;
  onText: (t: string) => void;
  onUndo: () => void;
  onFinish: () => void;
  onSetCurrent: (key: string) => void;
  onAddExercise: (t: ExerciseTemplate) => void;
  onEditSet: (exKey: string, setId: string, patch: Partial<LoggedSet>) => void;
  onDeleteSet: (exKey: string, setId: string) => void;
  onRemoveExercise: (exKey: string) => void;
  onHome: () => void;
}) {
  const { workout: w, settings } = props;
  const confirm = useConfirm();
  const elapsed = useElapsed(w.started_at);
  const [editing, setEditing] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const done = totalSets(w);
  const planned = w.exercises.reduce((n, e) => n + Math.max(e.planned_sets ?? 0, e.sets.length), 0);
  const progress = planned ? Math.min(1, done / planned) : 0;
  const fb = props.feedback;

  return (
    <main className="screen workout">
      <header className="topbar sticky">
        <button className="icon-btn" onClick={props.onHome} aria-label="Back to home">
          <Icon name="back" size={22} />
        </button>
        <div className="title">
          <b>{w.title}</b>
          <small>
            <Icon name="clock" size={13} /> {elapsed}
            <span className="dot">·</span>
            {done}
            {planned > done ? ` / ${planned}` : ''} sets
          </small>
        </div>
        <button className="btn primary small" onClick={props.onFinish}>
          Finish
        </button>
        {planned > 0 && (
          <span className="progress" aria-hidden="true">
            <span style={{ transform: `scaleX(${progress})` }} />
          </span>
        )}
      </header>

      <div key={fb?.n ?? 0} className={`feedback ${fb ? (fb.ok ? 'ok' : 'bad') : 'idle'}`} aria-live="polite">
        <span className="fb-icon" aria-hidden="true">
          <Icon name={fb ? (fb.ok ? 'check' : 'alert') : 'mic'} size={22} />
        </span>
        <span className="fb-text">
          {fb ? (
            <>
              {fb.heard && <small>“{fb.heard}”</small>}
              <span>{fb.text}</span>
            </>
          ) : (
            <>
              <small>Ready</small>
              <span>Say your first set, e.g. “bench press, 60 kilos, 10 reps”.</span>
            </>
          )}
        </span>
      </div>

      <section className="exercises">
        {w.exercises.length === 0 && (
          <div className="empty">
            <Icon name="dumbbell" size={30} />
            <p>No exercises yet. Just say one, or add it below.</p>
          </div>
        )}
        {w.exercises.map((e) => {
          const isCurrent = e.key === w.current;
          const target = e.planned_sets ?? 0;
          return (
            <article key={e.key} className={`exercise ${isCurrent ? 'current' : ''} ${target && e.sets.length >= target ? 'complete' : ''}`}>
              <div className="ex-head" onClick={() => props.onSetCurrent(e.key)}>
                <span className="ex-title">
                  {isCurrent && <span className="now">Now</span>}
                  <b>{shortTitle(e.title)}</b>
                </span>
                <span className="ex-count">
                  {target && e.sets.length >= target ? <Icon name="check" size={16} /> : null}
                  {e.sets.length}
                  {target ? `/${target}` : ''}
                </span>
                {e.sets.length === 0 && !e.planned_sets && (
                  <button
                    className="icon-btn small"
                    onClick={async (ev) => {
                      ev.stopPropagation();
                      if (await confirm({ title: `Remove ${shortTitle(e.title)}?`, message: 'It has no sets yet.', confirmLabel: 'Remove', danger: true }))
                        props.onRemoveExercise(e.key);
                    }}
                    aria-label={`Remove ${e.title}`}
                  >
                    <Icon name="close" size={16} />
                  </button>
                )}
              </div>
              {e.sets.length > 0 && (
                <div className="sets">
                  {e.sets.map((s, i) =>
                    editing === s.id ? (
                      <SetEditor
                        key={s.id}
                        set={s}
                        exType={e.ex_type}
                        unit={settings.unit}
                        onChange={(p) => props.onEditSet(e.key, s.id, p)}
                        onDelete={() => {
                          props.onDeleteSet(e.key, s.id);
                          setEditing(null);
                        }}
                        onClose={() => setEditing(null)}
                      />
                    ) : (
                      <SetLine
                        key={s.id}
                        set={s}
                        index={e.sets.slice(0, i + 1).filter((x) => x.type !== 'warmup').length}
                        unit={settings.unit}
                        active={w.last_set?.set === s.id}
                        onClick={() => setEditing(s.id)}
                      />
                    ),
                  )}
                </div>
              )}
            </article>
          );
        })}
        <button className="btn dashed" onClick={() => setPicking(true)}>
          <Icon name="plus" /> Add exercise
        </button>
      </section>

      <footer className="controls">
        <div className="mic-row">
          <button className="btn quiet undo" onClick={props.onUndo} disabled={!props.canUndo || props.busy}>
            <Icon name="undo" />
            <span>Undo</span>
          </button>
          <MicButton onText={props.onText} busy={props.busy} />
          <span />
        </div>
        <TextCommand onText={props.onText} busy={props.busy} />
      </footer>

      {picking && (
        <ExercisePicker
          templates={props.templates}
          onClose={() => setPicking(false)}
          onPick={(t) => {
            props.onAddExercise(t);
            setPicking(false);
          }}
        />
      )}
    </main>
  );
}
