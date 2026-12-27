import { useTranslation } from 'react-i18next'
import type { ComponentInfo, ListedParam, PropValues } from '../../../shared/types.ts'

interface Props {
  component: ComponentInfo
  /** What was chosen here; the rest is at its default. */
  values: PropValues
  onChange: (values: PropValues) => void
}

/** As many options as fit side by side; more are a list. */
const SIDE_BY_SIDE = 4

interface ControlProps {
  name: string
  param: ListedParam
  value: unknown
  set: (value: string | boolean) => void
}

/** Attributes whose values have a form worth saying. */
const FORMS = { src: 'src', href: 'href', 'data-open': 'modal' } as const

function Control({ name, param, value, set }: ControlProps) {
  const { t } = useTranslation()
  if (param.type === 'boolean') {
    return (
      <input
        type="checkbox"
        role="switch"
        aria-label={name}
        checked={!!value}
        onChange={(e) => set(e.target.checked)}
      />
    )
  }
  if (param.type === 'option') {
    const chosen = String(value ?? param.options![0])
    if (param.options!.length <= SIDE_BY_SIDE) {
      return (
        <div className="choices" role="group" aria-label={name}>
          {param.options!.map((option) => (
            <button key={option} aria-pressed={option === chosen} onClick={() => set(option)}>
              {option}
            </button>
          ))}
        </div>
      )
    }
    return (
      <select aria-label={name} value={chosen} onChange={(e) => set(e.target.value)}>
        {param.options!.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    )
  }
  const form = FORMS[param.attribute as keyof typeof FORMS]
  return (
    <input
      aria-label={name}
      placeholder={form ? t(`components.forms.${form}`) : (param.attribute ?? t('components.types.text'))}
      value={String(value ?? '')}
      onChange={(e) => set(e.target.value)}
    />
  )
}

/** What a component takes, to try out on the preview above, and what it tells of. */
export function Controls({ component: { params, events }, values, onChange }: Props) {
  const { t } = useTranslation()
  const rows = Object.entries(params).filter(([, p]) => p.type !== 'slot')
  // Only named: what goes in them is other components.
  const slots = Object.entries(params).filter(([, p]) => p.type === 'slot')
  const told = Object.entries(events)
  if (!rows.length && !slots.length && !told.length) return null
  const changed = Object.keys(values).length > 0
  return (
    <div className="controls">
      {rows.length > 0 && (
        <section>
          <div className="controls-head">
            <h3>{t('components.param')}</h3>
            <button disabled={!changed} onClick={() => onChange({})}>
              {t('components.reset')}
            </button>
          </div>
          <ul>
            {rows.map(([name, param]) => (
              <li key={name}>
                <div>
                  <code>{name}</code>
                  <span className="kind">{t(`components.types.${param.type}`)}</span>
                  {param.description && <p>{param.description}</p>}
                </div>
                <Control
                  name={name}
                  param={param}
                  value={values[name] ?? param.default}
                  set={(value) => onChange({ ...values, [name]: value })}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {slots.length > 0 && (
        <section>
          <div className="controls-head">
            <h3>{t('components.slot')}</h3>
          </div>
          <ul>
            {slots.map(([name, param]) => (
              <li key={name}>
                <div>
                  <code>{name}</code>
                </div>
                <p>{param.description}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {told.length > 0 && (
        <section>
          <div className="controls-head">
            <h3>{t('components.event')}</h3>
          </div>
          <ul>
            {told.map(([name, note]) => (
              <li key={name}>
                <div>
                  <code>{name}</code>
                </div>
                <p>{note}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
