import { useEffect, useState } from 'react';
import type { ExerciseTemplate, LoggedSet, Settings, Workout } from '../../shared/types';
import { shortTitle, totalSets } from '../../shared/workout';
import { ExercisePicker, MicButton, SetEditor, SetLine, TextCommand } from '../components';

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
  feedback: { text: string; ok: boolean; heard?: string } | null;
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
  const elapsed = useElapsed(w.started_at);
  const [editing, setEditing] = useState<{ ex: string; set: string } | null>(null);
  const [picking, setPicking] = useState(false);

  return (
    <main className="screen workout">
      <header className="bar sticky">
        <button className="ghost" onClick={props.onHome} aria-label="Back">
          ‹
        </button>
        <div className="title">
          <b>{w.title}</b>
          <small>
            {elapsed} · {totalSets(w)} sets
          </small>
        </div>
        <button className="primary" onClick={props.onFinish}>
          Finish
        </button>
      </header>

      <div className={`feedback ${props.feedback ? (props.feedback.ok ? 'ok' : 'bad') : ''}`} aria-live="polite">
        {props.feedback ? (
          <>
            {props.feedback.heard && <small>Heard: “{props.feedback.heard}”</small>}
            <span>{props.feedback.text}</span>
          </>
        ) : (
          <span className="hint">Say your first set, e.g. “bench press, 60 kilos, 10 reps”.</span>
        )}
      </div>

      <section className="exercises">
        {w.exercises.length === 0 && <p className="hint center">No exercises yet. Just say one, or add it below.</p>}
        {w.exercises.map((e) => (
          <article key={e.key} className={`exercise ${e.key === w.current ? 'current' : ''}`}>
            <div className="ex-head" onClick={() => props.onSetCurrent(e.key)}>
              <b>{shortTitle(e.title)}</b>
              <small>
                {e.sets.length}
                {e.planned_sets ? `/${e.planned_sets}` : ''} {(e.planned_sets ?? e.sets.length) === 1 ? 'set' : 'sets'}
              </small>
              {e.sets.length === 0 && (
                <button
                  className="ghost small"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    props.onRemoveExercise(e.key);
                  }}
                  aria-label={`Remove ${e.title}`}
                >
                  ✕
                </button>
              )}
            </div>
            <div className="sets">
              {e.sets.map((s, i) =>
                editing?.set === s.id ? (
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
                    onClick={() => setEditing({ ex: e.key, set: s.id })}
                  />
                ),
              )}
            </div>
          </article>
        ))}
        <button className="ghost addex" onClick={() => setPicking(true)}>
          + Add exercise
        </button>
      </section>

      <footer className="controls">
        <div className="mic-row">
          <button className="ghost undo" onClick={props.onUndo} disabled={!props.canUndo || props.busy}>
            ↶ Undo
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
