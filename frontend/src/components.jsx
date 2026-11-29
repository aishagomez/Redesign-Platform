import { NavLink } from "react-router-dom";
import { useState, useRef, useEffect } from "react";
import {
  Activity,
  BookOpen,
  FolderKanban,
  Info,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sun,
  Wrench,
  X,
  Files,
  ChartColumn,
} from "lucide-react";
import { friendlyErrorMessage } from "./errors";
import { applyTheme, getStoredTheme, persistTheme, systemTheme } from "./theme";

const NAV_ICONS = {
  grid: LayoutDashboard,
  folder: FolderKanban,
  files: Files,
  chart: ChartColumn,
  book: BookOpen,
  wrench: Wrench,
  pulse: Activity,
  info: Info,
};

export function LogoMark() {
  return (
    <svg className="logo-mark" width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#10283a" />
      <path d="M7 21.5c2.2-5.2 4.2-5.2 6.4 0s4.2 5.2 6.4 0 4.2-5.2 6.4 0" fill="none" stroke="#d7b56a" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M7 16.5c2.2-5.2 4.2-5.2 6.4 0s4.2 5.2 6.4 0 4.2-5.2 6.4 0" fill="none" stroke="#8fd0cb" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function StatusBadge({ status }) {
  const raw = status || "unknown";
  const label = String(raw).replaceAll("_", " ");
  return <span className={`status-badge status-${raw.toLowerCase()}`}>
    <span className="bdot"></span>
    {label}
  </span>;
}

export function Skeleton({ label = "Loading", rows = 4 }) {
  return (
    <div className="skeleton" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => <div className="skeleton-row" key={index} />)}
    </div>
  );
}

export function MetricCard({ label, value, delta, deltaType = "flat" }) {
  return (
    <div className="metric-card">
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
      {delta && <div className={`metric-delta ${deltaType}`}>{delta}</div>}
    </div>
  );
}

export function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.getAttribute("data-theme") || "light");

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    function syncSystemTheme() {
      if (getStoredTheme()) return;
      const next = systemTheme();
      applyTheme(next);
      setTheme(next);
    }
    media.addEventListener("change", syncSystemTheme);
    return () => media.removeEventListener("change", syncSystemTheme);
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    persistTheme(next);
    setTheme(next);
  }

  const isDark = theme === "dark";
  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggleTheme}
      aria-pressed={isDark}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Light mode" : "Dark mode"}
    >
      {isDark ? <Sun size={15} strokeWidth={1.75} /> : <Moon size={15} strokeWidth={1.75} />}
      <span>{isDark ? "Light" : "Dark"}</span>
    </button>
  );
}

export function ProfileMenu({ user, onLogout, onSettings }) {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const initials = user?.display_name
    ? user.display_name.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase()
    : user?.username?.slice(0, 2).toUpperCase() || "U";

  return (
    <div className={`profile-menu ${isOpen ? "is-open" : ""}`} ref={menuRef}>
      <button
        type="button"
        className="profile-trigger"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="profile-trigger-avatar">
          {user?.avatar_url ? (
            <img src={user.avatar_url} alt="Avatar" />
          ) : (
            initials
          )}
        </div>
        <span className="profile-trigger-name">{user?.display_name || user?.username}</span>
        <span className="profile-trigger-caret"></span>
      </button>

      <div className="profile-dropdown" role="menu">
        <div className="profile-dropdown-header">
          <div className="profile-trigger-avatar">
            {user?.avatar_url ? (
              <img src={user.avatar_url} alt="Avatar" />
            ) : (
              initials
            )}
          </div>
          <div>
            <div className="profile-dropdown-name">{user?.display_name || user?.username}</div>
            <div className="profile-dropdown-email">{user?.email}</div>
          </div>
        </div>

        <div className="profile-dropdown-divider"></div>

        {user?.role !== "guest" ? (
          <button type="button" className="profile-dropdown-item" onClick={() => { setIsOpen(false); onSettings?.(); }}>
            <Settings size={16} strokeWidth={1.75} />
            Settings
          </button>
        ) : null}

        <div className="profile-dropdown-divider"></div>

        <button type="button" className="profile-dropdown-item is-danger" onClick={() => { setIsOpen(false); onLogout?.(); }}>
          <LogOut size={16} strokeWidth={1.75} />
          Sign out
        </button>
      </div>
    </div>
  );
}

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", end: true, icon: "grid" },
  { to: "/projects", label: "Projects", icon: "folder" },
  { to: "/files", label: "My Files", icon: "files" },
  { to: "/reports", label: "Reports", icon: "chart" },
  { to: "/documentation", label: "Docs", icon: "book" },
  { to: "/tools", label: "Tools", icon: "wrench" },
  { to: "/monitoring", label: "Monitoring", icon: "pulse", admin: true },
  { to: "/about", label: "About", icon: "info" },
];

export function AppShell({ title, subtitle, actions, children, user, onLogout, onSettings }) {
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    if (!navOpen) return undefined;
    function onKeyDown(event) {
      if (event.key === "Escape") setNavOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [navOpen]);

  const items = NAV_ITEMS.filter((item) => !item.admin || user?.role === "admin");

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className={`top-nav ${navOpen ? "is-open" : ""}`}>
        <button
          type="button"
          className="nav-toggle"
          aria-label={navOpen ? "Close menu" : "Open menu"}
          aria-expanded={navOpen}
          aria-controls="app-navigation"
          onClick={() => setNavOpen((open) => !open)}
        >
          {navOpen ? <X size={16} strokeWidth={1.75} /> : <Menu size={16} strokeWidth={1.75} />}
        </button>
        <div className="brand">
          <LogoMark />
          <span className="brand-text">
            <span className="brand-name">Protein Redesign</span>
            <span className="brand-subtitle">Multi-stage workspace</span>
          </span>
        </div>
        <nav id="app-navigation" className="nav" aria-label="Primary">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className="nav-link"
              onClick={() => setNavOpen(false)}
            >
              <NavIcon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="top-nav-tools">
          <ThemeToggle />
          <ProfileMenu user={user} onLogout={onLogout} onSettings={onSettings} />
        </div>
      </header>
      <div
        className={`nav-backdrop ${navOpen ? "is-open" : ""}`}
        hidden={!navOpen}
        onClick={() => setNavOpen(false)}
      />
      <main className="main-panel" id="main-content" tabIndex={-1}>
        <div className="page-heading">
          <div>
            <h1>{title}</h1>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          {actions ? <div className="page-actions">{actions}</div> : null}
        </div>
        {children}
      </main>
    </div>
  );
}

function NavIcon({ name }) {
  const Icon = NAV_ICONS[name] || Info;
  return <Icon className="nav-icon" size={16} strokeWidth={1.75} aria-hidden="true" />;
}

export function Panel({ title, actions, children }) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>{title}</h2>
        </div>
        {actions}
      </div>
      <div className="panel-body">
        {children}
      </div>
    </section>
  );
}

export function PipelineCard({ pipeline }) {
  return (
    <div className="pipeline-card">
      <div className="pipeline-card-top">
        <div>
          <div className="eyebrow">{pipeline.project_name}</div>
          <div className="pipeline-title">Pipeline #{pipeline.pipeline_id}</div>
        </div>
        <StatusBadge status={pipeline.status} />
      </div>
      <div className="pipeline-meta">
        <div>Current stage: {pipeline.current_stage || "n/a"}</div>
        <div>Progress: {pipeline.progress.completed}/{pipeline.progress.total}</div>
      </div>
    </div>
  );
}

export function ExecutionTable({ rows, onOpen }) {
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Pipeline</th>
            <th>Status</th>
            <th>Current stage</th>
            <th>Progress</th>
            <th>Started</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.pipeline_id}>
              <td>
                <div className="table-primary">Pipeline #{row.pipeline_id}</div>
                <div className="table-secondary">{row.project_name}</div>
              </td>
              <td><StatusBadge status={row.status} /></td>
              <td>{row.current_stage || "n/a"}</td>
              <td className="num">{row.progress.completed}/{row.progress.total}</td>
              <td>{row.started_at ? new Date(row.started_at).toLocaleString() : "n/a"}</td>
              <td>
                <button className="link-button" onClick={() => onOpen(row)}>Open</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function WorkerStatusPanel({ workers, system }) {
  return (
    <div className="worker-grid">
      {workers.map((worker) => (
        <div className="worker-card" key={worker.name}>
          <div className="worker-title">{worker.name}</div>
          <StatusBadge status={worker.status} />
          <div className="worker-caption">{worker.hostname || "No heartbeat yet"}</div>
          <div className="worker-caption">
            Last seen: {worker.last_seen ? new Date(worker.last_seen).toLocaleTimeString() : "n/a"}
          </div>
        </div>
      ))}
      {Object.entries(system).map(([key, value]) => (
        <div className="worker-card" key={key}>
          <div className="worker-title">{key}</div>
          <StatusBadge status={value} />
        </div>
      ))}
    </div>
  );
}

export function ToolsPanel({ tools }) {
  return (
    <div className="worker-grid">
      {tools.map((tool) => (
        <div className="worker-card" key={tool.name}>
          <div className="worker-title">{tool.name}</div>
          <StatusBadge status={tool.status || "available"} />
          <div className="worker-caption">{tool.description || "No description"}</div>
          <div className="worker-caption">Params: {tool.parameters?.length || 0}</div>
        </div>
      ))}
    </div>
  );
}

export function ReadableFailure({ message }) {
  const detailsRef = useRef(null);

  function viewLog() {
    if (detailsRef.current) detailsRef.current.open = true;
  }

  return (
    <div className="readable-failure">
      <div className="failure-message">{friendlyErrorMessage(message)}</div>
      <button type="button" className="btn btn-secondary btn-sm" onClick={viewLog}>View log</button>
      <details className="error-details" ref={detailsRef}>
        <summary>Details</summary>
        <pre className="error-raw">{message || "No raw error was stored."}</pre>
      </details>
    </div>
  );
}

export function StageNode({ stage }) {
  return (
    <div className={`stage-node stage-${(stage.status || "pending").toLowerCase()}`}>
      <div className="stage-node-top">
        <div>
          <div className="eyebrow">Stage {stage.stage_order_index + 1}</div>
          <div className="stage-name">{stage.stage_name}</div>
        </div>
        <StatusBadge status={stage.status} />
      </div>
      <div className="stage-details">
        <div>Tool: {stage.tool}</div>
        <div>Retry count: {stage.retry_count}</div>
        <div>Task id: {stage.celery_task_id || "n/a"}</div>
      </div>
      {stage.error_message ? <ReadableFailure message={stage.error_message} /> : null}
    </div>
  );
}

export function ParameterFormGenerator({
  tool,
  values,
  projectFiles = [],
  uploadState = "",
  localId = "",
  onUploadFile,
  onChange,
}) {
  const visibleParameters = [...(tool?.parameters || [])]
    .filter((parameter) => !parameter.is_output)
    .filter((parameter) => parameter.name !== "output_dir")
    .sort((a, b) => (a.position ?? 999) - (b.position ?? 999));
  const primaryParameters = visibleParameters.filter(isPrimaryParameter);
  const advancedParameters = visibleParameters.filter((parameter) => !isPrimaryParameter(parameter));

  return (
    <div className="parameter-layout">
      <div className="parameter-stack">
        {primaryParameters.map((parameter) => {
          return renderParameterField(parameter, values, projectFiles, uploadState, localId, onUploadFile, onChange);
        })}
      </div>
      {advancedParameters.length ? (
        <details className="advanced-panel">
          <summary>Advanced parameters</summary>
          <div className="parameter-stack advanced-stack">
            {advancedParameters.map((parameter) =>
              renderParameterField(parameter, values, projectFiles, uploadState, localId, onUploadFile, onChange),
            )}
          </div>
        </details>
      ) : null}
    </div>
  );
}

function renderParameterField(parameter, values, projectFiles, uploadState, localId, onUploadFile, onChange) {
  const key = parameter.name;
  const currentValue = values[key] ?? parameter.default_value ?? (parameter.data_type === "bool" ? false : "");
  const inputType = parameter.data_type === "int" || parameter.data_type === "float" ? "number" : "text";
  const uploadKey = `${localId}:${key}`;
  const isPathParam = parameter.data_type === "file" || parameter.data_type === "directory";

  if (parameter.data_type === "bool") {
    return (
      <label key={key} className="field checkbox-field">
        <span>{parameter.ui_label || parameter.name}</span>
        <input
          type="checkbox"
          checked={Boolean(currentValue)}
          onChange={(event) => onChange(key, event.target.checked)}
        />
        {parameter.description && <small>{parameter.description}</small>}
      </label>
    );
  }

  if (isPathParam) {
    const matchingFiles = projectFiles.filter((file) => matchesProjectPathParameter(file, parameter));
    const uploadLabel = parameter.data_type === "directory" ? "Upload .zip" : "Upload file";
    return (
      <div key={key} className="field">
        <label>{parameter.ui_label || parameter.name}</label>
        <select
          value={currentValue}
          onChange={(event) => onChange(key, event.target.value)}
        >
          <option value="">Select uploaded file</option>
          {matchingFiles.map((file) => (
            <option key={file.relative_path} value={file.absolute_path}>
              {file.relative_path}
            </option>
          ))}
        </select>
        <div className="file-upload-row">
          <input
            type="file"
            accept={parameter.data_type === "directory" ? ".zip,application/zip" : undefined}
            onChange={(event) => onUploadFile?.(localId, key, event.target.files?.[0])}
          />
          <span className="table-secondary">{uploadLabel}</span>
          <span className="table-secondary">
            {uploadState === uploadKey ? "Uploading..." : currentValue.split(/[\\/]/).pop() || "No file selected"}
          </span>
        </div>
        {parameter.description && <small>{parameter.description}</small>}
      </div>
    );
  }

  return (
    <label key={key} className="field">
      <span>{parameter.ui_label || parameter.name}</span>
      <input
        type={inputType}
        value={currentValue}
        placeholder={parameter.format || parameter.name}
        onChange={(event) => onChange(key, event.target.value)}
      />
      {parameter.description && <small>{parameter.description}</small>}
    </label>
  );
}

function isPrimaryParameter(parameter) {
  if (!parameter.optional) return true;
  if (parameter.is_input) return true;
  return ["algorithm", "partners", "ligand_chain", "gen", "popsize", "mutp"].includes(parameter.name);
}

function matchesProjectPathParameter(file, parameter) {
  if (parameter.data_type === "directory") {
    return file.name.toLowerCase().endsWith(".zip");
  }
  const format = (parameter.format || "").toLowerCase();
  if (!format) return true;
  return file.name.toLowerCase().endsWith(`.${format}`);
}