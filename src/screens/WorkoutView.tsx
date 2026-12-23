import { useEffect, useRef, useState } from 'react';
import type { ExerciseTemplate, LoggedSet, Settings, Workout } from '../../shared/types';
import { doneSets, plannedTotal, shortTitle, totalSets } from '../../shared/workout';
import { ExercisePicker, MicButton, PendingLine, RpeChips, hasRpe, SetEditor, SetLine, TextCommand } from '../components';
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
  feedback: { text: string; ok: boolean; heard?: string; info?: boolean; n: number } | null;
  canUndo: boolean;
  onText: (t: string, alternatives?: string[]) => void;
  onUnclear: (heard: string) => void;
  onUndo: () => void;
  onFinish: () => void;
  onSetCurrent: (key: string) => void;
  onAddExercise: (t: ExerciseTemplate) => void;
  onEditSet: (exKey: string, setId: string, patch: Partial<LoggedSet>) => void;
  onDeleteSet: (exKey: string, setId: string) => void;
  onRemoveExercise: (exKey: string) => void;
  onTickSet: (exKey: string, setId: string) => void;
  onDiscard: () => void;
  onHome: () => void;
}) {
  const { workout: w, settings } = props;
  const confirm = useConfirm();
  const elapsed = useElapsed(w.started_at);
  const [editing, setEditing] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const done = totalSets(w);
  const planned = plannedTotal(w);
  const firstPending = (() => {
    const cur = w.exercises.find((e) => e.key === w.current);
    return cur?.sets.find((s) => s.pending)?.id ?? null;
  })();
  const progress = planned ? Math.min(1, done / planned) : 0;
  const fb = props.feedback;
  const lastEx = w.exercises.find((e) => e.key === w.last_set?.ex);
  const lastSet = lastEx?.sets.find((s) => s.id === w.last_set?.set && !s.pending);
  const showRpe = Boolean(lastEx && lastSet && hasRpe(lastEx.ex_type));

  // Keep the current exercise in view when the plan moves on to the next one.
  const list = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    list.current?.querySelector('.exercise.current')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [w.current]);

  return (
    <main className={`screen workout ${showRpe ? 'with-rpe' : ''}`}>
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
        <button
          className="icon-btn"
          aria-label="Discard workout"
          onClick={async () => {
            if (
              await confirm({
                title: 'Discard this workout?',
                message: 'All sets of this workout will be deleted from this phone. Nothing is saved to Hevy.',
                confirmLabel: 'Discard workout',
                cancelLabel: 'Keep training',
                danger: true,
              })
            )
              props.onDiscard();
          }}
        >
          <Icon name="trash" size={19} />
        </button>
        <button className="btn primary small" onClick={props.onFinish}>
          Finish
        </button>
        {planned > 0 && (
          <span className="progress" aria-hidden="true">
            <span style={{ transform: `scaleX(${progress})` }} />
          </span>
        )}
      </header>

      <div key={fb?.n ?? 0} className={`feedback ${fb ? (fb.info ? 'info' : fb.ok ? 'ok' : 'bad') : 'idle'}`} aria-live="polite">
        <span className="fb-icon" aria-hidden="true">
          <Icon name={fb && !fb.info ? (fb.ok ? 'check' : 'alert') : 'mic'} size={22} />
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

      <section className="exercises" ref={list}>
        {w.exercises.length === 0 && (
          <div className="empty">
            <Icon name="dumbbell" size={30} />
            <p>No exercises yet. Just say one, or add it below.</p>
          </div>
        )}
        {w.exercises.map((e) => {
          const isCurrent = e.key === w.current;
          const nDone = doneSets(e).length;
          const hasPlan = Boolean(e.planned_sets) || e.sets.some((s) => s.pending);
          const target = hasPlan ? e.sets.length : 0;
          const complete = hasPlan && nDone > 0 && !e.sets.some((s) => s.pending);
          return (
            <article key={e.key} className={`exercise ${isCurrent ? 'current' : ''} ${complete ? 'complete' : ''}`}>
              <div className="ex-head" onClick={() => props.onSetCurrent(e.key)}>
                <span className="ex-title">
                  {isCurrent && <span className="now">Now</span>}
                  <b>{shortTitle(e.title)}</b>
                </span>
                <span className="ex-count">
                  {complete ? <Icon name="check" size={16} /> : null}
                  {nDone}
                  {target ? `/${e.sets.length}` : ''}
                </span>
                {e.sets.length === 0 && !hasPlan && (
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
                    s.pending ? (
                      <PendingLine
                        key={s.id}
                        set={s}
                        index={e.sets.slice(0, i + 1).filter((x) => x.type !== 'warmup').length}
                        unit={settings.unit}
                        next={s.id === firstPending}
                        onClick={() => props.onTickSet(e.key, s.id)}
                      />
                    ) : editing === s.id ? (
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
                        onRpe={hasRpe(e.ex_type) ? (rpe) => props.onEditSet(e.key, s.id, { rpe }) : undefined}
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
        {showRpe && lastEx && lastSet && (
          <div className="last-rpe">
            <span>
              How hard was it? <small>RPE · {shortTitle(lastEx.title)}, last set</small>
            </span>
            <RpeChips value={lastSet.rpe} onChange={(rpe) => props.onEditSet(lastEx.key, lastSet.id, { rpe })} />
          </div>
        )}
        <div className="mic-row">
          <button className="btn undo" onClick={props.onUndo} disabled={!props.canUndo || props.busy}>
            <Icon name="undo" />
            <span>Undo</span>
          </button>
          <MicButton onText={props.onText} onUnclear={props.onUnclear} busy={props.busy} />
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
