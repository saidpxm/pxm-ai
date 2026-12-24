import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MODEL } from "@pxm/model-meta";
import { ChatView, type ChatNotice } from "./components/ChatView";
import { ControlsDrawer } from "./components/ControlsDrawer";
import { IconMenu, IconShield } from "./components/Icons";
import { ModelView, type ManifestState } from "./components/ModelView";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import { SkillsView } from "./components/SkillsView";
import { SubagentDrawer } from "./components/SubagentDrawer";
import { ThemeSwitcher, useTheme } from "./components/ThemeSwitcher";
import { RuntimeError, runtimeErrorMessage } from "./lib/errors";
import { buildHistory, conversationTitle, forkConversation, makeId } from "./lib/history";
import { createRuntime, type DownloadProgress, type Runtime, type RuntimeStatus, type VerifyResult } from "./lib/runtime";
import {
  DEFAULT_SKILLS,
  composeSystemPrompt,
  loadSkills,
  resolveSlashSkills,
  saveSkills,
  type Skill,
} from "./lib/skills";
import {
  DEFAULT_SETTINGS,
  loadConversations,
  loadSettings,
  saveConversations,
  saveSettings,
  type Conversation,
  type Settings,
} from "./lib/storage";
import { buildSubagentRequest, DEFAULT_SUBAGENT_INSTRUCTIONS } from "./lib/subagent";
import type { View } from "./lib/view";

interface PendingState {
  conversationId: string;
  controller: AbortController;
  kind: "chat" | "subagent";
}

interface ToastState {
  tone: "info" | "error" | "success";
  text: string;
}

const VIEW_META: Record<View, { kicker: string; label: string }> = {
  chat: { kicker: "Workspace", label: "Chat" },
  skills: { kicker: "Harness", label: "Skills" },
  model: { kicker: "Runtime", label: "Model manager" },
  settings: { kicker: "Preferences", label: "Settings" },
};

export function App() {
  const runtimeRef = useRef<Runtime | null>(null);
  if (!runtimeRef.current) runtimeRef.current = createRuntime();
  const runtime = runtimeRef.current;

  const [theme, chooseTheme] = useTheme();
  const [status, setStatus] = useState<RuntimeStatus | null>(null);
  const [view, setView] = useState<View>("chat");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [skills, setSkills] = useState<Skill[]>(() => loadSkills());
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [token, setToken] = useState("");

  const [manifest, setManifest] = useState<ManifestState>({ status: "idle" });
  const manifestRef = useRef<ManifestState>({ status: "idle" });
  manifestRef.current = manifest;

  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verify, setVerify] = useState<VerifyResult | null>(null);

  const [pending, setPending] = useState<PendingState | null>(null);
  const pendingRef = useRef<PendingState | null>(null);
  pendingRef.current = pending;

  const [chatNotice, setChatNotice] = useState<ChatNotice | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [subagentOpen, setSubagentOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const activeConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === activeId) ?? null,
    [conversations, activeId],
  );

  const showToast = useCallback((tone: ToastState["tone"], text: string) => {
    setToast({ tone, text });
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await runtime.getStatus());
    } catch (error) {
      showToast("error", runtimeErrorMessage(error));
    }
  }, [runtime, showToast]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveSkills(skills);
  }, [skills]);

  useEffect(() => {
    saveConversations(conversations);
  }, [conversations]);

  // Reset the sidebar state when the runtime reports a narrow viewport.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const query = window.matchMedia("(max-width: 900px)");
    const apply = () => setMobileSidebarOpen(false);
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (view === "model" || view === "chat") void refreshStatus();
    if (view !== "chat" && controlsOpen) setControlsOpen(false);
    if (view !== "chat" && subagentOpen) setSubagentOpen(false);
  }, [view, refreshStatus, controlsOpen, subagentOpen]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((previous) => {
      const next = { ...previous, ...patch };
      return {
        systemPrompt: next.systemPrompt.trim() ? next.systemPrompt : DEFAULT_SETTINGS.systemPrompt,
        temperature: next.temperature,
        topP: next.topP,
        maxTokens: next.maxTokens,
        mode: next.mode,
        remoteEndpoint: next.remoteEndpoint,
        sidebarCollapsed: next.sidebarCollapsed,
      };
    });
  }, []);

  const saveSkill = useCallback((skill: Skill) => {
    setSkills((previous) => {
      const exists = previous.some((entry) => entry.id === skill.id);
      return exists
        ? previous.map((entry) => (entry.id === skill.id ? skill : entry))
        : [...previous, skill];
    });
  }, []);

  const deleteSkill = useCallback((id: string) => {
    setSkills((previous) => previous.filter((skill) => skill.id !== id));
  }, []);

  const toggleSkill = useCallback((id: string, enabled: boolean) => {
    setSkills((previous) =>
      previous.map((skill) => (skill.id === id ? { ...skill, enabled } : skill)),
    );
  }, []);

  const resetSkills = useCallback(() => {
    setSkills(DEFAULT_SKILLS);
  }, []);

  const navigate = useCallback((next: View) => {
    setView(next);
    setMobileSidebarOpen(false);
  }, []);

  const newChat = useCallback(() => {
    setActiveId(null);
    setView("chat");
    setChatNotice(null);
    setMobileSidebarOpen(false);
  }, []);

  const selectConversation = useCallback((id: string) => {
    setActiveId(id);
    setView("chat");
    setChatNotice(null);
    setMobileSidebarOpen(false);
  }, []);

  const deleteConversation = useCallback(
    (id: string) => {
      if (pendingRef.current?.conversationId === id) return;
      setConversations((previous) => previous.filter((conversation) => conversation.id !== id));
      setActiveId((current) => (current === id ? null : current));
    },
    [],
  );

  const forkFromMessage = useCallback(
    (messageId: string) => {
      const current = conversations.find((conversation) => conversation.id === activeId);
      if (!current) return;
      const forked = forkConversation(current, messageId);
      if (!forked) return;
      if (pendingRef.current?.conversationId === current.id) return;
      setConversations((previous) => [forked, ...previous]);
      setActiveId(forked.id);
      setView("chat");
      setChatNotice(null);
      showToast("info", `Forked conversation from this message (${forked.messages.length} messages).`);
    },
    [activeId, conversations, showToast],
  );

  const fetchManifest = useCallback(async () => {
    setManifest({ status: "loading" });
    setVerify(null);
    try {
      const loaded = await runtime.fetchManifest();
      setManifest({ status: "ready", manifest: loaded });
    } catch (error) {
      const message = runtimeErrorMessage(error);
      setManifest({ status: "error", message });
      showToast("error", message);
    }
  }, [runtime, showToast]);

  // Fetch the manifest the first time the Model tab is opened.
  useEffect(() => {
    if (view === "model" && manifestRef.current.status === "idle") void fetchManifest();
  }, [view, fetchManifest]);

  const downloadModel = useCallback(async () => {
    const current = manifestRef.current;
    if (current.status !== "ready" || downloading || verifying) return;
    const target = current.manifest;
    setDownloading(true);
    setVerify(null);
    setProgress({
      phase: "download",
      receivedBytes: 0,
      totalBytes: target.model.sizeBytes,
      percent: 0,
    });
    try {
      const result = await runtime.downloadModel(target, (next) => setProgress(next));
      const verified: VerifyResult = {
        status: "verified",
        expected: target.model.sha256,
        actual: result.sha256,
        sizeBytes: result.sizeBytes,
        message: "Download verified. SHA-256 matches the release manifest and weights are stored in app-private storage.",
      };
      setVerify(verified);
      showToast("success", `${MODEL.name} downloaded and verified.`);
      await refreshStatus();
    } catch (error) {
      const code = error instanceof RuntimeError ? error.code : null;
      if (code === "CHECKSUM_MISMATCH" || code === "SIZE_MISMATCH") {
        setVerify({
          status: "mismatch",
          expected: target.model.sha256,
          actual: null,
          sizeBytes: null,
          message: runtimeErrorMessage(error),
        });
      }
      showToast("error", runtimeErrorMessage(error));
      await refreshStatus();
    } finally {
      setDownloading(false);
    }
  }, [runtime, downloading, verifying, refreshStatus, showToast]);

  const verifyModel = useCallback(async () => {
    const current = manifestRef.current;
    if (current.status !== "ready" || downloading || verifying) return;
    setVerifying(true);
    try {
      const result = await runtime.verifyModel(current.manifest);
      setVerify(result);
    } catch (error) {
      showToast("error", runtimeErrorMessage(error));
    } finally {
      setVerifying(false);
      await refreshStatus();
    }
  }, [runtime, downloading, verifying, refreshStatus, showToast]);

  const deleteModel = useCallback(async () => {
    if (downloading || verifying) return;
    try {
      await runtime.deleteModel();
      setVerify(null);
      setProgress(null);
      showToast("info", "Stored model deleted from this device.");
      await refreshStatus();
    } catch (error) {
      showToast("error", runtimeErrorMessage(error));
    }
  }, [runtime, downloading, verifying, refreshStatus, showToast]);

  const sendMessage = useCallback(
    (rawText: string): boolean => {
      if (pendingRef.current) return false;

      const resolved = resolveSlashSkills(rawText, skills);
      if (!resolved.text) {
        setChatNotice({
          tone: "info",
          text: "Type a task after the slash command, for example /reviewer review this function.",
        });
        return false;
      }
      const text = resolved.text;

      const now = Date.now();
      const userMessage = {
        id: makeId("msg"),
        role: "user" as const,
        content: text,
        createdAt: now,
      };

      const existing = activeId
        ? conversations.find((conversation) => conversation.id === activeId) ?? null
        : null;
      const conversationId = existing?.id ?? makeId("conv");
      const base: Conversation =
        existing ?? {
          id: conversationId,
          title: conversationTitle(text),
          messages: [],
          createdAt: now,
          updatedAt: now,
        };
      const updated: Conversation = {
        ...base,
        messages: [...base.messages, userMessage],
        updatedAt: now,
      };

      setConversations((previous) => {
        const without = previous.filter((conversation) => conversation.id !== conversationId);
        return [updated, ...without];
      });
      setActiveId(conversationId);
      setChatNotice(null);

      const history = buildHistory(updated.messages);
      const controller = new AbortController();
      const nextPending: PendingState = { conversationId, controller, kind: "chat" };
      pendingRef.current = nextPending;
      setPending(nextPending);

      const request = {
        messages: history,
        systemPrompt: composeSystemPrompt(settings.systemPrompt, resolved.skills),
        temperature: settings.temperature,
        topP: settings.topP,
        maxTokens: settings.maxTokens,
      };

      void runtime
        .chat(request, {
          mode: settings.mode,
          endpoint: settings.remoteEndpoint,
          token,
        })
        .then((result) => {
          const answeredAt = Date.now();
          const assistantMessage = {
            id: makeId("msg"),
            role: "assistant" as const,
            content: result.content,
            createdAt: answeredAt,
          };
          setConversations((previous) =>
            previous.map((conversation) =>
              conversation.id === conversationId
                ? {
                    ...conversation,
                    messages: [...conversation.messages, assistantMessage],
                    updatedAt: answeredAt,
                  }
                : conversation,
            ),
          );
          if (result.runtime === "remote") {
            setChatNotice({
              tone: "info",
              text: `Answered by ${result.model} through your configured remote endpoint.`,
            });
          }
        })
        .catch((error: unknown) => {
          const aborted = error instanceof RuntimeError && error.code === "ABORTED";
          setChatNotice({
            tone: aborted ? "info" : "error",
            text: runtimeErrorMessage(error),
          });
        })
        .finally(() => {
          if (pendingRef.current === nextPending) pendingRef.current = null;
          setPending((current) => (current === nextPending ? null : current));
        });

      return true;
    },
    [activeId, conversations, runtime, settings, skills, token],
  );

  const runSubagent = useCallback(
    (rawTask: string, rawInstructions: string): boolean => {
      if (pendingRef.current) return false;
      const cleanTask = rawTask.trim();
      if (!cleanTask) return false;

      const resolved = resolveSlashSkills(cleanTask, skills);
      const taskText = (resolved.text || cleanTask).slice(0, 4000);
      const now = Date.now();
      const existing = activeId
        ? conversations.find((conversation) => conversation.id === activeId) ?? null
        : null;
      const conversationId = existing?.id ?? makeId("conv");
      const created: Conversation | null = existing
        ? null
        : {
            id: conversationId,
            title: `Subagent · ${conversationTitle(taskText)}`,
            messages: [],
            createdAt: now,
            updatedAt: now,
          };
      if (created) {
        setConversations((previous) => [created, ...previous]);
      }
      setActiveId(conversationId);
      setView("chat");
      setChatNotice(null);

      const request = buildSubagentRequest({
        task: taskText,
        instructions: rawInstructions.trim() || DEFAULT_SUBAGENT_INSTRUCTIONS,
        baseSystemPrompt: settings.systemPrompt,
        conversation: existing,
        skills: resolved.skills,
        temperature: settings.temperature,
        topP: settings.topP,
        maxTokens: settings.maxTokens,
      });
      const controller = new AbortController();
      const nextPending: PendingState = { conversationId, controller, kind: "subagent" };
      pendingRef.current = nextPending;
      setPending(nextPending);

      void runtime
        .chat(request, {
          mode: settings.mode,
          endpoint: settings.remoteEndpoint,
          token,
        })
        .then((result) => {
          const answeredAt = Date.now();
          const assistantMessage = {
            id: makeId("msg"),
            role: "assistant" as const,
            content: result.content,
            createdAt: answeredAt,
            kind: "subagent" as const,
            task: taskText,
          };
          setConversations((previous) =>
            previous.map((conversation) =>
              conversation.id === conversationId
                ? {
                    ...conversation,
                    messages: [...conversation.messages, assistantMessage],
                    updatedAt: answeredAt,
                  }
                : conversation,
            ),
          );
          if (result.runtime === "remote") {
            setChatNotice({
              tone: "info",
              text: `Subagent answered by ${result.model} through your configured remote endpoint.`,
            });
          }
        })
        .catch((error: unknown) => {
          const aborted = error instanceof RuntimeError && error.code === "ABORTED";
          setChatNotice({
            tone: aborted ? "info" : "error",
            text: runtimeErrorMessage(error),
          });
        })
        .finally(() => {
          if (pendingRef.current === nextPending) pendingRef.current = null;
          setPending((current) => (current === nextPending ? null : current));
        });

      return true;
    },
    [activeId, conversations, runtime, settings, skills, token],
  );

  const stopGeneration = useCallback(() => {
    void runtime.cancel();
  }, [runtime]);

  const pendingHere = pending !== null && pending.conversationId === activeConversation?.id;
  const collapsed = sidebarCollapsed;

  return (
    <div
      className={`app-shell${collapsed ? " is-collapsed" : ""}`}
      data-platform={status?.platform ?? "unknown"}
    >
      <Sidebar
        conversations={conversations}
        activeId={activeId}
        view={view}
        collapsed={collapsed}
        mobileOpen={mobileSidebarOpen}
        pendingConversationId={pending?.conversationId ?? null}
        status={status}
        onToggleCollapsed={() => {
          const next = !sidebarCollapsed;
          setSidebarCollapsed(next);
          updateSettings({ sidebarCollapsed: next });
        }}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onNewChat={newChat}
        onSelectConversation={selectConversation}
        onDeleteConversation={deleteConversation}
        onNavigate={navigate}
      />

      <div className="workspace">
        <header className="topbar">
          <button
            type="button"
            className="icon-btn topbar-menu"
            aria-label="Open sidebar"
            onClick={() => setMobileSidebarOpen(true)}
          >
            <IconMenu size={18} />
          </button>
          <div className="topbar-title">
            <span className="topbar-kicker mono">{VIEW_META[view].kicker}</span>
            <span className="topbar-sep" aria-hidden="true">/</span>
            <span className="topbar-current">{VIEW_META[view].label}</span>
          </div>
          <div className="topbar-actions">
            <span className="local-badge mono" title="Prompts stay on this device unless you enable a remote endpoint">
              <IconShield size={13} />
              {settings.mode === "remote" ? "REMOTE ENABLED" : "LOCAL BY DEFAULT"}
            </span>
            <ThemeSwitcher theme={theme} onChoose={chooseTheme} />
          </div>
        </header>

        <main className="main">
          {view === "chat" ? (
            <ChatView
              conversation={activeConversation}
              pending={pending !== null}
              pendingHere={pendingHere}
              pendingKind={pendingHere ? pending?.kind ?? null : null}
              canCancel={runtime.capabilities.cancel}
              status={status}
              mode={settings.mode}
              systemPrompt={settings.systemPrompt}
              skills={skills}
              notice={chatNotice}
              controlsOpen={controlsOpen}
              onOpenControls={() => setControlsOpen(true)}
              onOpenSubagent={() => setSubagentOpen(true)}
              onOpenSkills={() => navigate("skills")}
              onOpenModel={() => navigate("model")}
              onOpenSettings={() => navigate("settings")}
              onSend={sendMessage}
              onStop={stopGeneration}
              onForkMessage={forkFromMessage}
            />
          ) : view === "skills" ? (
            <SkillsView
              skills={skills}
              onSave={saveSkill}
              onDelete={deleteSkill}
              onToggle={toggleSkill}
              onReset={resetSkills}
            />
          ) : view === "model" ? (
            <ModelView
              status={status}
              manifest={manifest}
              downloading={downloading}
              progress={progress}
              verifying={verifying}
              verify={verify}
              onRefreshStatus={() => void refreshStatus()}
              onFetchManifest={() => void fetchManifest()}
              onDownload={() => void downloadModel()}
              onVerify={() => void verifyModel()}
              onDelete={() => void deleteModel()}
            />
          ) : (
            <SettingsView
              theme={theme}
              onChooseTheme={chooseTheme}
              settings={settings}
              onUpdate={updateSettings}
              token={token}
              onTokenChange={setToken}
            />
          )}
        </main>
      </div>

      <ControlsDrawer
        open={controlsOpen && view === "chat"}
        settings={settings}
        onUpdate={updateSettings}
        onClose={() => setControlsOpen(false)}
      />

      <SubagentDrawer
        open={subagentOpen && view === "chat"}
        hasContext={(activeConversation?.messages.length ?? 0) > 0}
        pending={pending !== null}
        onRun={runSubagent}
        onClose={() => setSubagentOpen(false)}
      />

      {toast ? (
        <div className="toast-region" aria-live="polite">
          <div className="toast" data-tone={toast.tone} role={toast.tone === "error" ? "alert" : "status"}>
            <span className="notice-mark mono" aria-hidden="true">
              {toast.tone === "error" ? "!" : toast.tone === "success" ? "✓" : "i"}
            </span>
            <span>{toast.text}</span>
            <button
              type="button"
              className="icon-btn toast-close"
              aria-label="Dismiss notification"
              onClick={() => setToast(null)}
            >
              ×
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
