import type { Settings } from '../../shared/types';
import { formatVolume } from '../../shared/workout';
import { Icon, Stats } from '../ui';

export function Done({ stats, title, settings, onHome }: { stats: { minutes: number; sets: number; volume: number; exercises: number } | null; title: string; settings: Settings; onHome: () => void }) {
  return (
    <main className="screen done">
      <div className="done-hero">
        <div className="big-check" aria-hidden="true">
          <Icon name="check" size={52} />
        </div>
        <h1>Saved to Hevy</h1>
        <p className="hint">“{title}” is in your Hevy feed. Pull to refresh in the Hevy app if you don't see it yet.</p>
      </div>
      {stats && (
        <Stats
          items={[
            { icon: 'clock', label: 'Duration', value: `${stats.minutes} min` },
            { icon: 'dumbbell', label: 'Exercises', value: String(stats.exercises) },
            { icon: 'stack', label: 'Sets', value: String(stats.sets) },
            { icon: 'volume', label: 'Volume', value: formatVolume(stats.volume, settings.unit) },
          ]}
        />
      )}
      <button className="btn primary big" onClick={onHome}>
        Done
      </button>
    </main>
  );
}
