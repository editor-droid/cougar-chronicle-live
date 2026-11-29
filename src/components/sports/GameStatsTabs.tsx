'use client';

import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';

type TabId = 'byu' | 'opponent' | 'compare';

type Tab = { id: TabId; label: string; panel: ReactNode };

export default function GameStatsTabs({
  byuPanel,
  opponentLabel,
  opponentPanel,
  comparePanel,
}: {
  byuPanel: ReactNode;
  opponentLabel: string;
  opponentPanel: ReactNode;
  comparePanel: ReactNode;
}) {
  const tabs: Tab[] = [];
  if (byuPanel) tabs.push({ id: 'byu', label: 'BYU', panel: byuPanel });
  if (opponentPanel) tabs.push({ id: 'opponent', label: opponentLabel, panel: opponentPanel });
  if (comparePanel) tabs.push({ id: 'compare', label: 'Compare', panel: comparePanel });

  const defaultId = tabs.find((tab) => tab.id === 'byu')?.id ?? tabs[0]?.id;
  const [selected, setSelected] = useState<TabId | undefined>(defaultId);
  const uid = useId();

  if (tabs.length === 0) return null;
  if (tabs.length === 1) return tabs[0].panel;

  const current = tabs.find((tab) => tab.id === selected) ?? tabs[0];

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === current.id);
    let next = index;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % tabs.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else return;
    event.preventDefault();
    const tab = tabs[next];
    setSelected(tab.id);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${tab.id}"]`)?.focus();
  }

  return (
    <div className="game-stats-tabs">
      <div
        className="game-stats-tabs__list"
        role="tablist"
        aria-label="Game statistics"
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab) => {
          const isSelected = tab.id === current.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${uid}-${tab.id}`}
              data-tab={tab.id}
              aria-selected={isSelected}
              aria-controls={`${uid}-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              className="game-stats-tabs__tab"
              onClick={() => setSelected(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${uid}-panel-${tab.id}`}
          aria-labelledby={`${uid}-${tab.id}`}
          hidden={tab.id !== current.id}
        >
          {tab.id === current.id ? tab.panel : null}
        </div>
      ))}
    </div>
  );
}
