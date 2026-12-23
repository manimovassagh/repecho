import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ExerciseTemplate, LogEntry, LoggedSet, Settings, Workout } from '../shared/types';
import { addExercise, applyAction, completeSetById, deleteSet, describeUndo, newWorkout, planSummary, removeExercise, shortTitle, updateSet, workoutStats, type PlannedSet } from '../shared/workout';
import { COMMON_EXERCISES, buildGrammar } from '../shared/voiceGrammar';
import { Spinner } from './components';
import { ApiError, getMe, logout, type Me } from './lib/api';
import { getRoutines, getTemplates, type Routine } from './lib/hevyData';
import { chooseTranscript, interpret } from './lib/interpret';
import { buzz, clearMicReport, isListening, say } from './lib/speech';
import {
  cacheClear,
  isOnboarded,
  loadMe,
  loadSettings,
  loadUndo,
  loadWorkout,
  saveMe,
  saveSettings,
  saveUndo,
  saveWorkout,
  setOnboarded,
} from './lib/storage';
import { loadVoice, setVoiceGrammar } from './lib/voiceEngine';
import { useWakeLock } from './lib/wakeLock';
import { Connect } from './screens/Connect';
import { Done } from './screens/Done';
import { Icon, useConfirm } from './ui';
import { Home } from './screens/Home';
import { Review } from './screens/Review';
import { SettingsView } from './screens/SettingsView';
import { WorkoutView } from './screens/WorkoutView';

type Screen = 'home' | 'workout' | 'review' | 'settings' | 'done';

function guessType(sets: { weight_kg: number | null; reps: number | null; duration_seconds?: number | null }[]) {
  if (sets.some((s) => s.duration_seconds)) return 'duration';
  if (sets.some((s) => s.weight_kg)) return 'weight_reps';
  return 'reps_only';
}

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [meError, setMeError] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [workout, setWorkoutState] = useState<Workout | null>(loadWorkout);
  const [undo, setUndoState] = useState<Workout[]>(loadUndo);
  const [screen, setScreen] = useState<Screen>(() => (loadWorkout() ? 'workout' : 'home'));
  const [templates, setTemplates] = useState<ExerciseTemplate[]>([]);
  const [templatesState, setTemplatesState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [routines, setRoutines] = useState<Routine[] | null>(null);
  const [routinesError, setRoutinesError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; ok: boolean; heard?: string; info?: boolean; n: number } | null>(null);
  const confirm = useConfirm();
  const [firstRun, setFirstRun] = useState(!isOnboarded());
  const [saved, setSaved] = useState<{ title: string; stats: ReturnType<typeof workoutStats> } | null>(null);

  // Refs so async voice handling always sees the latest state.
  const wRef = useRef(workout);
  const undoRef = useRef(undo);

  const commit = useCallback((w: Workout | null, stack?: Workout[]) => {
    wRef.current = w;
    setWorkoutState(w);
    saveWorkout(w);
    if (stack) {
      undoRef.current = stack;
      setUndoState(stack);
      saveUndo(stack);
    }
  }, []);

  useWakeLock(settings.keepAwake && screen === 'workout');

  // Every screen starts at its top, not where the last one was scrolled to.
  useLayoutEffect(() => {
    window.scrollTo(0, 0); // braces matter: newer browsers return a promise here, which React would call
  }, [screen]);

  // Who am I? Also reads ?connected / ?auth_error after the OAuth redirect.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.has('auth_error')) setAuthError(q.get('auth_error'));
    if (q.has('auth_error') || q.has('connected')) history.replaceState(null, '', '/');
    getMe()
      .then((m) => {
        saveMe(m);
        setMe(m);
      })
      .catch(() => {
        // No signal in the gym: carry on with the account and workout stored on this phone.
        const last = loadMe();
        if (last) setMe(last);
        else setMeError(true);
      });
  }, []);

  const loadHevyData = useCallback(
    (force = false) => {
      if (!me?.connected || !me.user) return;
      const uid = me.user.id;
      setTemplatesState('loading');
      getTemplates(uid, force)
        .then((t) => {
          setTemplates(t);
          setTemplatesState('ready');
        })
        .catch(() => setTemplatesState('error'));
      setRoutinesError(null);
      if (force) setRoutines(null);
      getRoutines(uid, force)
        .then(setRoutines)
        .catch((e) => setRoutinesError(e instanceof ApiError && e.status === 0 ? "You're offline." : "Couldn't load routines from Hevy."));
    },
    [me],
  );
  useEffect(() => loadHevyData(), [loadHevyData]);

  // Our own speech engine: fetched once connected, tuned to this workout and the user's library.
  useEffect(() => {
    if (me?.connected) void loadVoice();
  }, [me]);
  const inWorkout = workout?.exercises.map((e) => e.title).join('\n') ?? '';
  useEffect(() => {
    const now = inWorkout.split('\n').filter(Boolean);
    const planned = routines?.flatMap((r) => r.exercises.map((e) => e.title)) ?? [];
    setVoiceGrammar(buildGrammar(now, [...COMMON_EXERCISES, ...planned, ...templates.filter((t) => t.is_custom).map((t) => t.title)]));
  }, [inWorkout, routines, templates]);

  const updateSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  const notify = (text: string, ok: boolean, heard?: string, info = false) => {
    setFeedback((f) => ({ text, ok, heard, info, n: (f?.n ?? 0) + 1 }));
    buzz(ok);
    // Never talk while the mic is open: it would hear and log our own voice.
    if (settings.voiceFeedback && !isListening()) say(text);
  };

  // Utterances are handled strictly one after another, so a voice result and a
  // typed line can never overwrite each other's changes.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const handleText = (text: string, alternatives?: string[]) => {
    queue.current = queue.current
      .then(() => {
        const w = wRef.current;
        const pick = alternatives && w ? chooseTranscript(alternatives, w, settings, templates) : text;
        return processText(pick);
      })
      .catch(() => undefined);
    return queue.current;
  };

  const processText = async (text: string) => {
    const w0 = wRef.current;
    if (!w0) return;
    setBusy(true);
    try {
      const { items } = await interpret(text, w0, settings, templates, Boolean(me?.ai));
      let w = wRef.current ?? w0;
      let stack = undoRef.current;
      const msgs: string[] = [];
      let ok = items.length > 0;
      let finish = false;
      for (const it of items) {
        if (it.action.kind === 'undo') {
          if (stack.length) {
            const prev = stack[stack.length - 1];
            msgs.push(describeUndo(w, prev, settings.unit));
            w = prev;
            stack = stack.slice(0, -1);
          } else {
            msgs.push('Nothing to undo');
            ok = false;
          }
          continue;
        }
        const r = applyAction(w, it.action, { settings, transcript: text, exercise: it.exercise, unresolvedName: it.unresolvedName });
        if (r.changed) stack = [...stack, w];
        w = r.workout;
        msgs.push(r.message);
        ok = ok && r.ok;
        finish ||= Boolean(r.finish);
      }
      if (!items.length) msgs.push("Sorry, I didn't get that");
      const entry: LogEntry = { at: new Date().toISOString(), text, result: msgs.join('. '), ok };
      w = { ...w, log: [...w.log, entry].slice(-80) };
      commit(w, stack);
      notify(msgs.join('. '), ok, text);
      if (finish) setScreen('review');
    } finally {
      setBusy(false);
    }
  };

  const doUndo = () => {
    queue.current = queue.current.then(() => {
      const stack = undoRef.current;
      const cur = wRef.current;
      if (!stack.length || !cur) return;
      const prev = stack[stack.length - 1];
      commit(prev, stack.slice(0, -1));
      notify(describeUndo(cur, prev, settings.unit), true);
    });
  };

  const mutate = (fn: (w: Workout) => Workout) => {
    const w = wRef.current;
    if (!w) return;
    commit(fn(w), [...undoRef.current, w]);
  };

  const startWorkout = (r?: Routine) => {
    let w = newWorkout(r?.title ?? 'Voice workout', r?.id ?? null);
    if (r) {
      const byId = new Map(templates.map((t) => [t.id, t]));
      for (const e of r.exercises) {
        const t = byId.get(e.exercise_template_id) ?? { id: e.exercise_template_id, title: e.title, type: guessType(e.sets) };
        const plan: PlannedSet[] = e.sets.map((s) => ({
          type: (['warmup', 'normal', 'failure', 'dropset'].includes(s.type) ? s.type : 'normal') as PlannedSet['type'],
          weight_kg: s.weight_kg ?? null,
          reps: s.reps ?? null,
          rep_min: s.rep_range?.start ?? null,
          rep_max: s.rep_range?.end ?? null,
          duration_seconds: s.duration_seconds ?? null,
          distance_meters: s.distance_meters ?? null,
        }));
        w = addExercise(w, t, plan.length ? plan : undefined, e.superset_id);
      }
    }
    commit(w, []);
    const first = w.exercises[0];
    if (first && r) {
      const plan = planSummary(first, settings.unit);
      notify(`First: ${shortTitle(first.title)}${plan ? `, ${plan}` : ''}. Say “done” after each set.`, true, undefined, true);
    } else setFeedback(null);
    setScreen('workout');
  };

  const confirmReplace = () =>
    confirm({
      title: 'Start a new workout?',
      message: `“${wRef.current?.title}” is still in progress and hasn't been saved. Starting a new one deletes it.`,
      confirmLabel: 'Start new workout',
      cancelLabel: 'Keep current',
      danger: true,
    });

  const tickSet = (exKey: string, setId: string) => {
    queue.current = queue.current.then(() => {
      const w = wRef.current;
      if (!w) return;
      const r = completeSetById(w, exKey, setId, settings);
      if (!r.changed) return;
      commit(r.workout, [...undoRef.current, w]);
      notify(r.message, true);
    });
  };

  const discardWorkout = () => {
    commit(null, []);
    setFeedback(null);
    setScreen('home');
  };

  const editSet = (exKey: string, setId: string, patch: Partial<LoggedSet>) => mutate((w) => updateSet(w, exKey, setId, patch));
  const delSet = (exKey: string, setId: string) => mutate((w) => deleteSet(w, exKey, setId));

  if (meError) {
    return (
      <main className="screen center">
        <div className="empty">
          <Icon name="alert" size={30} />
          <p>Can't reach RepEcho right now. Check your connection.</p>
          <button className="btn primary" onClick={() => location.reload()}>
            Retry
          </button>
        </div>
      </main>
    );
  }
  if (!me) {
    return (
      <main className="screen center">
        <Spinner />
      </main>
    );
  }
  if (!me.connected || !me.user) return <Connect error={authError} />;

  const user = me.user;

  if (screen === 'settings') {
    return (
      <SettingsView
        settings={settings}
        onChange={updateSettings}
        name={user.name}
        onBack={() => setScreen(wRef.current ? 'workout' : 'home')}
        onRefresh={() => {
          cacheClear('');
          loadHevyData(true);
          setScreen('home');
        }}
        onHelp={() => {
          setFirstRun(true);
          setScreen('home');
        }}
        onLogout={async () => {
          const ok = await confirm({
            title: 'Disconnect Hevy?',
            message: wRef.current
              ? 'You have an unsaved workout. It stays on this phone, but you need to connect again to save it.'
              : 'You can connect again at any time.',
            confirmLabel: 'Disconnect',
            danger: true,
            icon: 'logout',
          });
          if (!ok) return;
          await logout().catch(() => undefined);
          cacheClear('');
          saveMe(null);
          clearMicReport();
          setMe({ connected: false });
        }}
      />
    );
  }

  if (screen === 'done') {
    return <Done stats={saved?.stats ?? null} title={saved?.title ?? 'Workout'} settings={settings} onHome={() => setScreen('home')} />;
  }

  if (workout && screen === 'review') {
    return (
      <Review
        workout={workout}
        settings={settings}
        onBack={() => setScreen('workout')}
        onEditSet={editSet}
        onDeleteSet={delSet}
        onReconnect={() => (location.href = '/api/auth/login')}
        onDiscard={() => {
          commit(null, []);
          setScreen('home');
        }}
        onSaved={() => {
          setSaved({ title: workout.title, stats: workoutStats(workout) });
          commit(null, []);
          setScreen('done');
        }}
      />
    );
  }

  if (workout && screen === 'workout') {
    return (
      <WorkoutView
        workout={workout}
        settings={settings}
        templates={templates}
        busy={busy}
        feedback={feedback}
        canUndo={undo.length > 0}
        onText={handleText}
        onUnclear={(heard) => notify("I didn't catch that. Please say it again.", false, heard || undefined)}
        onUndo={doUndo}
        onFinish={() => setScreen('review')}
        onSetCurrent={(key) => mutate((w) => ({ ...w, current: key }))}
        onAddExercise={(t) =>
          mutate((w) => {
            const w2 = addExercise(w, t);
            return { ...w2, current: w2.exercises[w2.exercises.length - 1].key };
          })
        }
        onEditSet={editSet}
        onTickSet={tickSet}
        onDiscard={discardWorkout}
        onDeleteSet={delSet}
        onRemoveExercise={(k) => mutate((w) => removeExercise(w, k))}
        onHome={() => setScreen('home')}
      />
    );
  }

  return (
    <>
      <Home
        inProgress={workout ? workout.title : null}
        onResume={() => setScreen('workout')}
        name={user.name}
        pic={user.pic}
        routines={routines}
        routinesError={routinesError}
        templatesState={templatesState}
        onEmpty={async () => {
          if (wRef.current && !(await confirmReplace())) return;
          startWorkout();
        }}
        onRoutine={async (r) => {
          if (wRef.current && !(await confirmReplace())) return;
          startWorkout(r);
        }}
        onSettings={() => setScreen('settings')}
        onRetry={() => loadHevyData(true)}
        firstRun={firstRun}
        onDismissHelp={() => {
          setOnboarded();
          setFirstRun(false);
        }}
      />
    </>
  );
}
