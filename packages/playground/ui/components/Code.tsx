/** Code and reports, in tabs: the source of a sound, how to use it, what it measures, its data. */

import type { JSX } from "preact";
import { useState } from "preact/hooks";

import { Icon } from "../icons.tsx";
import { toast } from "../state.ts";

const TOKEN =
  /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(import|from|export|const|let|type|function|return|new|await|async|true|false|null|undefined)\b|\b(\d[\d_]*(?:\.\d+)?)\b|([A-Za-z_$][\w$]*)(?=\s*\()/g;

const KINDS = ["comment", "string", "keyword", "number", "call"] as const;

/** TypeScript, coloured just enough to read: comments, strings, keywords, numbers, calls. */
function highlight(code: string): JSX.Element[] {
  const parts: JSX.Element[] = [];
  let last = 0;
  for (const match of code.matchAll(TOKEN)) {
    const kind = KINDS[match.slice(1).findIndex((group) => group !== undefined)];
    if (match.index > last) parts.push(<span key={last}>{code.slice(last, match.index)}</span>);
    parts.push(
      <span key={match.index} class={`tok-${kind ?? "text"}`}>
        {match[0]}
      </span>,
    );
    last = match.index + match[0].length;
  }
  if (last < code.length) parts.push(<span key={last}>{code.slice(last)}</span>);
  return parts;
}

export interface Tab {
  readonly id: string;
  readonly label: string;
  /** Made when the tab is first shown: some of these take a render to produce. */
  readonly text: () => string;
  /** Whether to colour it as TypeScript. */
  readonly code: boolean;
  /** A line under the tabs: where this comes from. */
  readonly note?: string;
}

export function Tabs({ tabs }: { tabs: readonly Tab[] }): JSX.Element {
  const [chosen, setChosen] = useState(tabs[0]?.id ?? "");
  const tab = tabs.find((each) => each.id === chosen) ?? tabs[0];
  if (!tab) return <div />;
  let text: string;
  try {
    text = tab.text();
  } catch (error) {
    text = error instanceof Error ? error.message : String(error);
  }
  /** Left and right move between the tabs, as they do in any row of tabs. */
  const move = (event: KeyboardEvent): void => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const role = event.target instanceof HTMLElement ? event.target.getAttribute("role") : null;
    if (step === 0 || role !== "tab") return;
    const at = tabs.findIndex((each) => each.id === tab.id);
    const next = tabs[(at + step + tabs.length) % tabs.length];
    if (!next) return;
    event.preventDefault();
    setChosen(next.id);
    document.querySelector<HTMLElement>(`#tab-${next.id}`)?.focus();
  };
  const copy = (): void => {
    navigator.clipboard.writeText(text).then(
      () => toast(`Copied the ${tab.label.toLowerCase()}`),
      () => toast("The browser did not allow copying"),
    );
  };
  return (
    <section class="tabs">
      <div class="tabs-bar" role="tablist" aria-label="About this sound" onKeyDown={move}>
        {tabs.map((each) => (
          <button
            key={each.id}
            id={`tab-${each.id}`}
            role="tab"
            aria-selected={each.id === tab.id}
            aria-controls="tab-panel"
            tabIndex={each.id === tab.id ? 0 : -1}
            onClick={() => setChosen(each.id)}
          >
            {each.label}
          </button>
        ))}
        <button class="tabs-copy" onClick={copy} aria-label={`Copy the ${tab.label.toLowerCase()}`}>
          <Icon name="copy" size={14} /> Copy
        </button>
      </div>
      {tab.note ? <p class="tabs-note">{tab.note}</p> : null}
      <pre
        class="code"
        id="tab-panel"
        role="tabpanel"
        aria-labelledby={`tab-${tab.id}`}
        tabIndex={0}
      >
        <code>{tab.code ? highlight(text) : text}</code>
      </pre>
    </section>
  );
}
