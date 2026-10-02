import { hashForWorkspace, type WorkspaceId } from '../lib/workspace.js';

const ITEMS: Array<{ id: WorkspaceId; label: string }> = [
  { id: 'live', label: 'Live' },
  { id: 'exceptions', label: 'Exceptions' },
  { id: 'admin', label: 'Admin' },
];

export function WorkspaceNav(props: {
  current: WorkspaceId;
  onSelect: (id: WorkspaceId) => void;
}) {
  return (
    <nav className="workspace-nav" aria-label="RCC workspaces" data-testid="workspace-nav">
      {ITEMS.map((item) => (
        <a
          key={item.id}
          href={hashForWorkspace(item.id)}
          aria-current={props.current === item.id ? 'page' : undefined}
          data-testid={`nav-${item.id}`}
          onClick={(event) => {
            event.preventDefault();
            props.onSelect(item.id);
          }}
        >
          {item.label}
        </a>
      ))}
    </nav>
  );
}
