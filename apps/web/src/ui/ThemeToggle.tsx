import { useTheme, type Theme } from '../theme.ts';
import { Icon } from './Icon.tsx';

const OPTIONS: { value: Theme; label: string; icon: 'sun' | 'moon' }[] = [
  { value: 'light', label: 'Claro', icon: 'sun' },
  { value: 'dark', label: 'Oscuro', icon: 'moon' },
];

export function ThemeToggle() {
  const { theme, choose } = useTheme();

  return (
    <fieldset className="border-line bg-surface-muted flex gap-0.5 rounded-lg border p-0.5">
      <legend className="sr-only">Tema</legend>
      {OPTIONS.map(({ value, label, icon }) => (
        <label
          key={value}
          className="text-muted has-checked:bg-surface has-checked:text-text has-focus-visible:outline-accent flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm font-medium has-checked:shadow-sm has-focus-visible:outline-2"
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
