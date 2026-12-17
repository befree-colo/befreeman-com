import type { CareerContentBundle, Skill } from '@befreeman/content';

/** How many skills each category shows in the home page preview. */
export const PREVIEW_PER_CATEGORY = 6;

export interface SummaryCategory {
  id: string;
  name: string;
  skills: Skill[];
  more: number;
}

/**
 * Each category's most-used skills (by how many achievements demonstrate them), ties in skills
 * list order, at most `PREVIEW_PER_CATEGORY`, with how many more the category has.
 */
export function summarize(content: CareerContentBundle): SummaryCategory[] {
  const uses = new Map<string, number>();
  for (const a of content.achievements)
    for (const id of new Set(a.skills)) uses.set(id, (uses.get(id) ?? 0) + 1);
  const byId = new Map(content.skills.map((s) => [s.id, s]));
  return content.skillCategories.map((c) => {
    const skills = c.skills.flatMap((id) => byId.get(id) ?? []);
    // Array.prototype.sort is stable, so equal counts keep the skills list order.
    const ranked = [...skills].sort((x, y) => (uses.get(y.id) ?? 0) - (uses.get(x.id) ?? 0));
    return {
      id: c.id,
      name: c.name,
      skills: ranked.slice(0, PREVIEW_PER_CATEGORY),
      more: Math.max(0, skills.length - PREVIEW_PER_CATEGORY),
    };
  });
}

/** Home page preview: static, needs no JavaScript. The interactive radar lives on `/skills`. */
export function SkillsSummary({ content }: { content: CareerContentBundle }) {
  const categories = summarize(content);
  return (
    <section className="text-ink" aria-labelledby="skills-summary-heading" data-testid="skills-summary">
      <header className="mb-10 max-w-3xl">
        <p className="mb-3 font-mono text-sm uppercase tracking-[0.2em] text-accent">Toolbox</p>
        <h2 id="skills-summary-heading" className="font-display text-3xl font-bold">
          Skills
        </h2>
        <p className="mt-4 text-lg text-ink-muted">What I work with, and where I have proven it.</p>
      </header>
      <div className="grid gap-8 md:grid-cols-3">
        {categories.map((c) => (
          <section key={c.id} aria-labelledby={`skills-summary-${c.id}`} data-category={c.id}>
            <h3 id={`skills-summary-${c.id}`} className="mb-3 font-display text-lg font-bold">
              {c.name}
            </h3>
            <ul className="flex flex-wrap gap-2">
              {c.skills.map((s) => (
                <li
                  key={s.id}
                  data-entity-id={s.id}
                  className="inline-flex items-center gap-2 rounded-pill bg-surface-raised px-3 py-1.5 text-sm font-medium ring-1 ring-border"
                >
                  {s.name}
                  <span className="font-mono text-xs opacity-80" aria-hidden="true">
                    {s.proficiency}/5
                  </span>
                  <span className="sr-only">, proficiency {s.proficiency} of 5</span>
                </li>
              ))}
            </ul>
            {c.more > 0 ? (
              <p className="mt-3 text-sm text-ink-muted" data-testid="more-skills">
                +{c.more} more
              </p>
            ) : null}
          </section>
        ))}
      </div>
      <p className="mt-8">
        <a href="/skills">Explore skills →</a>
      </p>
    </section>
  );
}
