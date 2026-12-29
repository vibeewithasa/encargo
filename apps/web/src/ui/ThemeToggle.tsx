import { useTheme, type Theme } from '../theme.ts';
import { Icon } from './Icon.tsx';

const OPTIONS: { value: Theme; label: string; icon: 'sun' | 'moon' }[] = [
  { value: 'light', label: 'Claro', icon: 'sun' },
  { value: 'dark', label: 'Oscuro', icon: 'moon' },
];

export function ThemeToggle() {
  const { theme, choose } = useTheme();

  return (
    <fieldset className="border-line bg-surface-muted rounded-control relative grid grid-cols-2 border p-0.5">
      <legend className="sr-only">Tema</legend>
      {/* Las dos mitades miden lo mismo, así que la marca solo tiene que correrse una. */}
      <span
        aria-hidden="true"
        data-thumb
        className={`bg-surface border-control-line ease-standard absolute inset-y-0.5 left-0.5 w-[calc(50%-0.125rem)] rounded-[0.5rem] border shadow-sm transition-[translate] ${theme === 'dark' ? 'translate-x-full' : ''}`}
      />
      {OPTIONS.map(({ value, label, icon }) => (
        <label
          key={value}
          className="text-muted has-checked:text-text hover:text-text has-focus-visible:outline-accent relative flex min-h-8 min-w-9 cursor-pointer items-center justify-center gap-1.5 rounded-[0.5rem] px-2.5 text-sm font-semibold transition-colors has-focus-visible:outline-2"
        >
          <input
            type="radio"
            name="theme"
            value={value}
            checked={theme === value}
            onChange={() => choose(value)}
            className="sr-only"
          />
          <Icon name={icon} />
          <span className="max-[26rem]:sr-only">{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
