import { useTranslation } from 'react-i18next'
import type { ComponentInfo } from '../../../shared/types.ts'

/** What the preview is told to tag on a screen: each copy the design tab counts there. */
export function useComponentMarks() {
  const { t } = useTranslation()
  return (components: ComponentInfo[], screen: string) =>
    components.flatMap((component) => {
      const from = t(component.from === 'project' ? 'screens.projectComponent' : 'screens.systemComponent')
      return component.copies
        .filter((copy) => copy.screen === screen && copy.id)
        .map((copy) => {
          const given = Object.entries(copy.props ?? {}).map(([name, value]) => `${name}: ${value}`)
          return { id: copy.id, label: component.name, tip: [component.name, from, ...given].join('\n') }
        })
    })
}
