import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { matchExercises } from '../shared/exerciseMatch';
import type { ExerciseTemplate, LoggedSet, SetType, Unit } from '../shared/types';
import { SET_TYPES } from '../shared/types';
import { LB_TO_KG, formatDuration, formatWeight, usesDuration, usesReps, usesWeight } from '../shared/workout';
import { onVoiceState, voiceState } from './lib/voiceEngine';
import { Icon } from './ui';
import { parseLocal } from '../shared/localParser';
import { abortListening, listen, speechSupported, traceMic, type Listener } from './lib/speech';

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

/* ---------- Mic: hold to talk, or tap to start and tap to stop ---------- */

/** Milliseconds of silence that end a sentence: short when it is complete, longer when it isn't. */
function silenceFor(text: string): number {
  const p = parseLocal(text, { unit: 'kg', last: null });
  const a = p.actions[0];
  const complete = p.confident && a && a.kind !== 'switch_exercise' && a.kind !== 'unknown' && !(a.kind === 'add_set' && a.reps == null && a.duration_seconds == null);
  return complete ? 1200 : 2800;
}

export function MicButton({ onText, onUnclear, busy }: { onText: (t: string, alternatives?: string[]) => void; onUnclear: (heard: string) => void; busy: boolean }) {
  const [listening, setListening] = useState(false);
  const [tapMode, setTapMode] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Listener | null>(null);
  const downAt = useRef(0);
  const startedAt = useRef<number | null>(null);
  const lastSpeech = useRef(0);
  const sentence = useRef('');
  const mode = useRef<'hold' | 'tap'>('hold');
  const timer = useRef<number>();
  const engine = useSyncExternalStore(onVoiceState, voiceState);
  const supported = speechSupported();

  const stop = () => {
    window.clearInterval(timer.current);
    rec.current?.stop();
  };

  const toTapMode = () => {
    mode.current = 'tap';
    setTapMode(true);
  };

  const start = () => {
    setError(null);
    setInterim('');
    setListening(true);
    setTapMode(false);
    mode.current = 'hold';
    startedAt.current = null;
    lastSpeech.current = 0;
    sentence.current = '';
    const openedAt = Date.now();
    // Whatever the phone does, silence ends the recording; nothing stays open for long.
    timer.current = window.setInterval(() => {
      const now = Date.now();
      if (lastSpeech.current) {
        // A finished sentence is logged quickly; "leg press …" gets time for the numbers.
        const patience = silenceFor(sentence.current) + (mode.current === 'hold' ? 1500 : 0);
        if (now - lastSpeech.current > patience) stop();
      } else if (startedAt.current !== null) {
        if (now - startedAt.current > (mode.current === 'hold' ? 12_000 : 7000)) stop();
      } else if (now - openedAt > 45_000) stop(); // permission dialog left open
    }, 200);
    rec.current = listen({
      onStart: () => (startedAt.current = Date.now()),
      onInterim: (t) => {
        sentence.current = t;
        lastSpeech.current = Date.now();
        setInterim(t);
      },
      onFinal: (t, alts) => onText(t, alts),
      onUnclear,
      onError: (code) =>
        setError(
          code === 'not-allowed' || code === 'service-not-allowed'
            ? 'Microphone or speech recognition is blocked. Allow both in your phone settings, or type below.'
            : code === 'network'
              ? 'Speech service unreachable. Type below instead.'
              : `Mic error (${code}). Try again or type below.`,
        ),
      onEnd: (heard) => {
        window.clearInterval(timer.current);
        setListening(false);
        setTapMode(false);
        setInterim('');
        rec.current = null;
        if (!heard) setError("I didn't hear anything. Speak English, close to the phone, or type below.");
      },
    });
  };

  useEffect(() => () => rec.current?.abort(), []);

  if (!supported) {
    return (
      <p className="hint">
        Voice input isn't supported in this browser. Use the text box (your keyboard's 🎤 dictation works too), or open RepEcho in
        Chrome or Safari.
      </p>
    );
  }

  const label = listening
    ? interim
      ? `“${interim.length > 60 ? '…' + interim.slice(-60) : interim}”`
      : tapMode
        ? 'Listening… tap to stop'
        : 'Listening… release to log'
    : busy
      ? 'Working…'
      : engine === 'loading'
        ? 'Preparing voice (40 MB, first time only)…'
        : 'Tap or hold to talk';

  return (
    <div className="mic-wrap">
      <button
        type="button"
        className={`mic ${listening ? 'on' : ''}`}
        disabled={busy && !listening}
        aria-label={listening ? 'Stop listening' : 'Hold to talk'}
        onPointerDown={(e) => {
          e.preventDefault();
          if (listening) return stop(); // second tap in tap mode
          downAt.current = Date.now();
          try {
            e.currentTarget.setPointerCapture(e.pointerId); // still get the release if the finger slides off
          } catch {
            /* not supported */
          }
          start();
        }}
        onPointerUp={() => {
          if (!listening) return;
          traceMic('release');
          // Released after holding, unless the permission dialog was in the way.
          if (Date.now() - downAt.current > 450 && startedAt.current !== null) stop();
          else toTapMode();
        }}
        onPointerCancel={() => {
          // The phone took over the touch (permission dialog, scrolling): keep listening.
          traceMic('touch cancelled');
          if (listening) toTapMode();
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {listening ? (
          <svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true">
            <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true">
            <path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z" />
          </svg>
        )}
      </button>
      <div className="mic-label" aria-live="polite">
        {label}
      </div>
      {error && <div className="err small">{error}</div>}
    </div>
  );
}

export function TextCommand({ onText, busy }: { onText: (t: string) => void; busy: boolean }) {
  const [v, setV] = useState('');
  return (
    <form
      className="textcmd"
      onSubmit={(e) => {
        e.preventDefault();
        const t = v.trim();
        abortListening(); // typing wins over an open mic
        if (t) onText(t);
        setV('');
      }}
    >
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder='e.g. "bench 60 kilos 10 reps"'
        enterKeyHint="send"
        autoComplete="off"
        autoCorrect="off"
        aria-label="Type a set"
      />
      <button type="submit" className="btn" disabled={busy || !v.trim()}>
        Log
      </button>
    </form>
  );
}

/* ---------- Set editing ---------- */

const RPES = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10];

/** RPE makes sense for strength sets, not for timed/cardio ones. */
export const hasRpe = (exType: string) => usesReps(exType);

/** Difficulty 6–10 (the values Hevy accepts). Tapping the selected one clears it. */
export function RpeChips({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="rpe-chips" role="group" aria-label="RPE, how hard was the set">
      {RPES.map((v) => (
        <button key={v} type="button" className={value === v ? 'sel' : ''} aria-pressed={value === v} aria-label={`RPE ${v}`} onClick={() => onChange(value === v ? null : v)}>
          {v}
        </button>
      ))}
    </div>
  );
}

const typeLabel: Record<SetType, string> = { normal: 'Normal', warmup: 'Warm-up', dropset: 'Drop set', failure: 'Failure' };

function NumField(props: { label: string; value: number | null; step?: string; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(props.value == null ? '' : String(props.value));
  useEffect(() => setText(props.value == null ? '' : String(props.value)), [props.value]);
  return (
    <label className="numfield">
      <span>{props.label}</span>
      <input
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          const t = e.target.value.replace(',', '.');
          setText(t);
          if (t === '') props.onChange(null);
          else if (!Number.isNaN(Number(t))) props.onChange(Number(t));
        }}
      />
    </label>
  );
}

export function SetEditor(props: {
  set: LoggedSet;
  exType: string;
  unit: Unit;
  onChange: (patch: Partial<LoggedSet>) => void;
  onDelete: () => void;
  onClose?: () => void;
}) {
  const { set: s, exType, unit } = props;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Keep the editor's buttons clear of the mic area at the bottom.
    if (props.onClose) box.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [props.onClose]);
  const shown = s.weight_kg == null ? null : unit === 'lb' ? Math.round((s.weight_kg / LB_TO_KG) * 10) / 10 : s.weight_kg;
  return (
    <div className="seteditor" ref={box}>
      <div className="row">
        {(usesWeight(exType) || s.weight_kg != null) && (
          <NumField
            label={unit}
            value={shown}
            onChange={(v) => props.onChange({ weight_kg: v == null ? null : unit === 'lb' ? Math.round(v * LB_TO_KG * 1000) / 1000 : v })}
          />
        )}
        {(usesReps(exType) || s.reps != null) && (
          <NumField label="reps" value={s.reps} onChange={(v) => props.onChange({ reps: v == null ? null : Math.round(v) })} />
        )}
        {(usesDuration(exType) || s.duration_seconds != null) && (
          <NumField label="sec" value={s.duration_seconds} onChange={(v) => props.onChange({ duration_seconds: v == null ? null : Math.round(v) })} />
        )}
      </div>
      <div className="row types">
        {SET_TYPES.map((t) => (
          <button key={t} type="button" className={`chip ${s.type === t ? 'sel' : ''}`} onClick={() => props.onChange({ type: t })}>
            {typeLabel[t]}
          </button>
        ))}
      </div>
      {hasRpe(exType) && (
        <div className="rpe-edit">
          <span className="rpe-label">RPE · how hard was it?</span>
          <RpeChips value={s.rpe} onChange={(rpe) => props.onChange({ rpe })} />
        </div>
      )}
      {s.transcript && s.transcript !== 'tapped' && <div className="transcript">“{s.transcript}”</div>}
      <div className="row end">
        <button type="button" className="btn danger-quiet small" onClick={props.onDelete}>
          <Icon name="trash" size={16} /> Delete
        </button>
        {props.onClose && (
          <button type="button" className="btn small" onClick={props.onClose}>
            <Icon name="check" size={16} /> Done
          </button>
        )}
      </div>
    </div>
  );
}

export function SetLine({ set, index, unit, active, onClick, onRpe }: {
  set: LoggedSet;
  index: number;
  unit: Unit;
  active?: boolean;
  onClick?: () => void;
  /** Given for strength sets: shows the RPE cell. */
  onRpe?: (v: number | null) => void;
}) {
  const [picking, setPicking] = useState(false);
  const badge = set.type === 'warmup' ? 'W' : set.type === 'dropset' ? 'D' : set.type === 'failure' ? 'F' : String(index);
  const weight = set.weight_kg == null ? null : set.weight_kg === 0 ? 'BW' : formatWeight(set.weight_kg, unit);
  const parts: string[] = [];
  if (weight) parts.push(weight);
  if (set.reps != null) parts.push(`${set.reps}`);
  return (
    <div className="setrow">
      <button type="button" className={`setline ${active ? 'active' : ''}`} onClick={onClick} aria-label="Edit set">
      <span className={`badge t-${set.type}`}>{badge}</span>
      <span className="val">
        {weight}
        {weight && set.reps != null && <em>×</em>}
        {set.reps != null && `${set.reps}`}
        {set.duration_seconds != null && `${weight || set.reps != null ? ' · ' : ''}${formatDuration(set.duration_seconds)}`}
        {set.distance_meters != null && ` · ${set.distance_meters} m`}
        {!parts.length && set.duration_seconds == null && set.distance_meters == null && '—'}
      </span>
      <span className="tags">
        {set.type === 'failure' && <span className="tag">Failure</span>}
        {set.type === 'dropset' && <span className="tag">Drop</span>}
      </span>
      </button>
      {onRpe && (
        <button
          type="button"
          className={`rpe-cell ${set.rpe != null ? 'has' : ''}`}
          aria-expanded={picking}
          aria-label={set.rpe != null ? `RPE ${set.rpe}, change` : 'Add RPE'}
          onClick={() => setPicking((p) => !p)}
        >
          <small>RPE</small>
          <b>{set.rpe ?? '–'}</b>
        </button>
      )}
      {picking && onRpe && (
        <RpeChips
          value={set.rpe}
          onChange={(v) => {
            onRpe(v);
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}

/** A planned set from the routine: tap (or say "done") to tick it. */
export function PendingLine({ set, index, unit, next, onClick }: { set: LoggedSet; index: number; unit: Unit; next?: boolean; onClick: () => void }) {
  const badge = set.type === 'warmup' ? 'W' : set.type === 'dropset' ? 'D' : set.type === 'failure' ? 'F' : String(index);
  const weight = set.weight_kg ? formatWeight(set.weight_kg, unit) : null;
  return (
    <button type="button" className={`setline pending ${next ? 'next' : ''}`} onClick={onClick} aria-label={`Mark set ${badge} done`}>
      <span className={`badge t-${set.type}`}>{badge}</span>
      <span className="val">
        {weight}
        
        {(() => {
          const reps = set.reps ?? (set.rep_min != null && set.rep_max != null && set.rep_min !== set.rep_max ? `${set.rep_min}–${set.rep_max}` : set.rep_min ?? set.rep_max);
          return (
            <>
              {weight && reps != null && <em>×</em>}
              {reps != null && `${reps}`}
              {!weight && reps != null && ' reps'}
              {set.duration_seconds != null && `${weight || reps != null ? ' · ' : ''}${formatDuration(set.duration_seconds)}`}
              {!weight && reps == null && set.duration_seconds == null && 'planned'}
            </>
          );
        })()}
      </span>
      <span className="tick">{next ? <span className="say">say “done”</span> : null}<span className="circle"><Icon name="check" size={16} /></span></span>
    </button>
  );
}

/* ---------- Exercise picker (search the user's Hevy exercises) ---------- */

export function ExercisePicker({ templates, onPick, onClose }: { templates: ExerciseTemplate[]; onPick: (t: ExerciseTemplate) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const results = useMemo(
    () => (q.trim() ? matchExercises(q, templates, { limit: 30 }).map((m) => m.template) : templates.slice(0, 30)),
    [q, templates],
  );
  return (
    <div className="sheet" role="dialog" aria-label="Add exercise">
      <div className="sheet-head">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search exercises" aria-label="Search exercises" />
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
      </div>
      {!templates.length && <p className="hint">Your exercise list is still loading…</p>}
      <ul className="picklist">
        {results.map((t) => (
          <li key={t.id}>
            <button onClick={() => onPick(t)}>
              <Icon name="dumbbell" size={18} />
              <span>{t.title}</span>
              {t.is_custom && <small>custom</small>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const EXAMPLES = [
  'done',
  'done, 8',
  'bench press, 60 kilos, 10 reps',
  'same again',
  'no, 9',
  'squats 100 for 5, warm up',
  '3 sets of 12 at 20 kilos',
  'pull ups, bodyweight, 8 reps',
  'plank 60 seconds',
  'undo',
  'next exercise',
  "I'm done",
];

export function Credits() {
  return (
    <p className="credits">
      RepEcho · built by{' '}
      <a href="https://github.com/manimovassagh" target="_blank" rel="noreferrer">
        ManiS
      </a>{' '}
      for Hevy Labs · not affiliated with Hevy
      <br />
      <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a>
    </p>
  );
}
