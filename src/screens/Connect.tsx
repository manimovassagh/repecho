import { Credits } from '../components';
import { Icon } from '../ui';

const ERRORS: Record<string, string> = {
  denied: 'You declined access in Hevy. RepEcho needs it to save your workouts.',
  state_mismatch: 'The login link expired. Please try again.',
  token_failed: "Hevy didn't accept the login. Please try again.",
  missing_code: 'Hevy returned no login code. Please try again.',
  hevy_error: 'Hevy reported an error. Please try again.',
};

const STEPS = [
  { icon: 'lock' as const, title: 'Connect Hevy', text: 'One tap. Your password is never shared with RepEcho.' },
  { icon: 'mic' as const, title: 'Say your sets', text: '“Bench press, 60 kilos, 10 reps”, “same again”, “no, 9”.' },
  { icon: 'check' as const, title: 'Review & save', text: 'Check the workout, then it’s saved to your Hevy account.' },
];

export function Connect({ error }: { error: string | null }) {
  return (
    <main className="screen connect">
      <section className="hero">
        <div className="hero-icon" aria-hidden="true">
          <img src="/icon.svg" alt="" width="84" height="84" />
        </div>
        <h1>RepEcho</h1>
        <p className="tagline">Say your sets. They land in Hevy.</p>
      </section>

      <ol className="steps">
        {STEPS.map((s, i) => (
          <li key={s.title} style={{ animationDelay: `${80 * i}ms` }}>
            <span className="step-icon">
              <Icon name={s.icon} size={20} />
            </span>
            <span>
              <b>{s.title}</b>
              <small>{s.text}</small>
            </span>
          </li>
        ))}
      </ol>

      {error && (
        <div className="notice bad" role="alert">
          <Icon name="alert" />
          <span>{ERRORS[error] ?? 'Login failed. Please try again.'}</span>
        </div>
      )}

      <div className="cta">
        <a className="btn primary big" href="/api/auth/login">
          Connect Hevy
        </a>
        <p className="fineprint">
          RepEcho sees your Hevy username and picture, reads your exercises and routines, and only adds workouts you confirm. It never changes
          or deletes existing workouts. Works with free and Pro accounts.
        </p>
      </div>
      <Credits />
    </main>
  );
}
