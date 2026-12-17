import type { EventBus } from '@befreeman/mfe-contract';
import { ContactPath, Conversation } from './Conversation';
import type { ConversationStore } from './store';

function Intro({ name }: { name: string }) {
  return (
    <header className="mb-8 max-w-3xl">
      <p className="mb-3 font-mono text-sm uppercase tracking-[0.2em] text-accent">Career agent</p>
      <h1 id="ask-heading" className="font-display text-4xl font-bold">
        Ask about my career
      </h1>
      <p className="mt-4 text-lg text-ink-muted">
        An AI agent answers questions about {name}'s roles, achievements, skills and patents, using only the
        content of this site. Each answer links to the evidence behind it.
      </p>
    </header>
  );
}

/** The `/ask` page as plain HTML: shown to everyone until the remote takes over, and all a visitor without JavaScript gets. */
export function AskPageStatic({ name }: { name: string }) {
  return (
    <section className="text-ink" aria-labelledby="ask-heading" data-testid="ask-page">
      <Intro name={name} />
      <div className="max-w-2xl rounded-lg bg-surface-raised p-6 ring-1 ring-border" data-testid="needs-js">
        <p>The agent needs JavaScript to run. Turn it on and reload this page to ask a question.</p>
        <div className="mt-3">
          <ContactPath lead="Or ask me yourself" />
        </div>
      </div>
    </section>
  );
}

/** The `/ask` page, mounted: the same conversation as the panel, full page. */
export function AskPage({ name, store, bus }: { name: string; store: ConversationStore; bus: EventBus }) {
  return (
    <section className="text-ink" aria-labelledby="ask-heading" data-testid="ask-page">
      <Intro name={name} />
      <div className="flex h-[min(44rem,75vh)] max-w-2xl flex-col rounded-lg bg-surface-raised p-4 ring-1 ring-border">
        <Conversation store={store} bus={bus} />
      </div>
      <div className="mt-6">
        <ContactPath />
      </div>
    </section>
  );
}
