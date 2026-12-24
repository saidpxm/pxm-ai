import type { RuntimeStatus } from "../lib/runtime";
import type { Conversation } from "../lib/storage";
import type { View } from "../lib/view";
import { IconChat, IconModel, IconPanel, IconPlus, IconSettings, IconSparkles, IconTrash } from "./Icons";
import { Logo } from "./Logo";

interface SidebarProps {
  conversations: Conversation[];
  activeId: string | null;
  view: View;
  collapsed: boolean;
  mobileOpen: boolean;
  pendingConversationId: string | null;
  status: RuntimeStatus | null;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onNavigate: (view: View) => void;
}

const NAV: Array<{ id: View; label: string; Icon: typeof IconChat }> = [
  { id: "chat", label: "Chat", Icon: IconChat },
  { id: "skills", label: "Skills", Icon: IconSparkles },
  { id: "model", label: "Model", Icon: IconModel },
  { id: "settings", label: "Settings", Icon: IconSettings },
];

export function Sidebar({
  conversations,
  activeId,
  view,
  collapsed,
  mobileOpen,
  pendingConversationId,
  status,
  onToggleCollapsed,
  onCloseMobile,
  onNewChat,
  onSelectConversation,
  onDeleteConversation,
  onNavigate,
}: SidebarProps) {
  const live = status !== null && status.inferenceEngine !== "none";
  return (
    <>
      {mobileOpen ? (
        <div className="sidebar-scrim" aria-hidden="true" onClick={onCloseMobile} />
      ) : null}
      <aside
        className={`sidebar${collapsed ? " is-collapsed" : ""}${mobileOpen ? " is-mobile-open" : ""}`}
        aria-label="Workspace sidebar"
      >
        <div className="sidebar-head">
          <div className="brand">
            <Logo size={26} title="PXM AI" />
            <div className="brand-text">
              <span className="brand-name">PXM AI</span>
              <span className="brand-version mono">1.0 · LOCAL-FIRST</span>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn sidebar-collapse"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-pressed={collapsed}
            onClick={onToggleCollapsed}
          >
            <IconPanel size={16} />
          </button>
        </div>

        <div className="sidebar-actions">
          <button type="button" className="btn btn-primary new-chat" onClick={onNewChat} title="New chat">
            <IconPlus size={15} />
            <span className="sidebar-label">New chat</span>
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Workspace sections">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className="nav-item"
              data-active={view === item.id}
              aria-current={view === item.id ? "page" : undefined}
              title={item.label}
              onClick={() => onNavigate(item.id)}
            >
              <item.Icon size={16} />
              <span className="sidebar-label">{item.label}</span>
              {item.id === "chat" && pendingConversationId ? (
                <span className="nav-live mono sidebar-label">live</span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="history">
          <div className="sidebar-kicker mono sidebar-label">
            <span>History</span>
            <span>{conversations.length}</span>
          </div>
          {conversations.length === 0 ? (
            <p className="history-empty sidebar-label">
              No conversations yet. Chats are stored only on this device.
            </p>
          ) : (
            <ul className="history-list">
              {conversations.map((conversation) => {
                const active = conversation.id === activeId && view === "chat";
                return (
                  <li key={conversation.id} className="history-row" data-active={active}>
                    <button
                      type="button"
                      className="history-open"
                      title={conversation.title}
                      onClick={() => onSelectConversation(conversation.id)}
                    >
                      <span className="history-title">{conversation.title}</span>
                      <span className="history-meta mono">
                        {conversation.messages.length} msg
                        {pendingConversationId === conversation.id ? " · generating" : ""}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="history-delete icon-btn"
                      aria-label={`Delete conversation: ${conversation.title}`}
                      title="Delete conversation"
                      disabled={pendingConversationId === conversation.id}
                      onClick={() => onDeleteConversation(conversation.id)}
                    >
                      <IconTrash size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="sidebar-foot">
          <span className={live ? "status-dot status-dot-live" : "status-dot"} aria-hidden="true" />
          <div className="sidebar-foot-text sidebar-label">
            <span className="sidebar-foot-title">
              {status ? status.inferenceLabel : "Checking runtime…"}
            </span>
            <span className="sidebar-foot-sub mono">
              {status ? status.platformLabel : "PXM AI 1.0.0"}
            </span>
          </div>
        </div>
      </aside>
    </>
  );
}
