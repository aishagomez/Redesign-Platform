import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  getProjectFiles,
  getServiceTypes,
  getTools,
  runPipeline,
  uploadProjectFile,
} from "./api";
import { Panel, ParameterFormGenerator, validateToolValues } from "./components";

const STEPS = ["Tools", "Parameters", "Review", "Launch"];

export function NewRunPage({ user }) {
  const { projectId, pipelineId } = useParams();
  const navigate = useNavigate();
  const [tools, setTools] = useState([]);
  const [serviceTypes, setServiceTypes] = useState([]);
  const [files, setFiles] = useState([]);
  const [stages, setStages] = useState([]);
  const [step, setStep] = useState(0);
  const [pause, setPause] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [uploading, setUploading] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([getTools(), getServiceTypes(), getProjectFiles(projectId)])
      .then(([toolList, typeList, fileList]) => {
        if (!active) return;
        setTools(toolList || []);
        setServiceTypes(typeList || []);
        setFiles(fileList || []);
      })
      .catch((err) => {
        if (active) setError(err.message || "Unable to load tools.");
      });
    return () => {
      active = false;
    };
  }, [projectId]);

  const groups = useMemo(() => groupTools(tools, serviceTypes), [tools, serviceTypes]);

  function addTool(tool) {
    setStages((current) => [
      ...current,
      {
        localId: crypto.randomUUID(),
        toolId: tool.id,
        stageName: serviceName(tool, serviceTypes) || tool.name,
        params: defaultParams(tool, files),
      },
    ]);
  }

  function updateStage(localId, patch) {
    setStages((current) => current.map((stage) => (stage.localId === localId ? { ...stage, ...patch } : stage)));
  }

  async function upload(localId, parameterName, file) {
    if (!file) return;
    setUploading(`${localId}:${parameterName}`);
    setError("");
    try {
      const uploaded = await uploadProjectFile(projectId, file, `pipeline_${pipelineId}`);
      updateStage(localId, {
        params: {
          ...(stages.find((stage) => stage.localId === localId)?.params || {}),
          [parameterName]: uploaded.absolute_path,
        },
      });
    } catch (err) {
      setError(err.message || "Unable to upload the file.");
    } finally {
      setUploading("");
    }
  }

  function goNext() {
    if (step === 0 && !stages.length) {
      setError("Add at least one tool.");
      return;
    }
    if (step === 1) {
      const nextErrors = {};
      stages.forEach((stage) => {
        const tool = tools.find((item) => item.id === Number(stage.toolId));
        const messages = validateToolValues(tool, stage.params);
        if (Object.keys(messages).length) nextErrors[stage.localId] = messages;
      });
      setFieldErrors(nextErrors);
      if (Object.keys(nextErrors).length) {
        setError("Fill the required parameters before review.");
        return;
      }
    }
    setError("");
    setStep((current) => Math.min(current + 1, STEPS.length - 1));
  }

  async function launch() {
    setBusy(true);
    setError("");
    try {
      await runPipeline(projectId, pipelineId, {
        pause_between_stages: pause,
        stage_order: stages.map((stage) => {
          const tool = tools.find((item) => item.id === Number(stage.toolId));
          return {
            stage_name: stage.stageName,
            tool_id: Number(stage.toolId),
            tool: tool?.name || "",
            params: stage.params,
          };
        }),
      });
      navigate(`/projects/${projectId}/pipelines/${pipelineId}`);
    } catch (err) {
      setError(err.message || "Unable to launch the run.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="new-run">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/projects">Projects</Link>
        <span>/</span>
        <Link to={`/projects/${projectId}/pipelines/${pipelineId}`}>Pipeline #{pipelineId}</Link>
        <span>/</span>
        <span>New run</span>
      </nav>
      <ol className="run-steps">
        {STEPS.map((label, index) => (
          <li key={label} className={index === step ? "is-current" : index < step ? "is-done" : ""}>
            <span>{index + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      {error ? <div className="error-box">{error}</div> : null}
      {step === 0 ? (
        <Panel title="Choose tools">
          <div className="tool-pick-grid">
            {groups.map((group) => (
              <section key={group.name}>
                <h3>{group.name}</h3>
                {group.tools.map((tool) => (
                  <button type="button" className="tool-pick" key={tool.id} onClick={() => addTool(tool)}>
                    <strong>{tool.name}</strong>
                    <span>{tool.description || tool.version || "Add to this run"}</span>
                  </button>
                ))}
              </section>
            ))}
            {!groups.length ? <div className="empty-state">No tools are available yet.</div> : null}
          </div>
          <ol className="run-order">
            {stages.map((stage, index) => {
              const tool = tools.find((item) => item.id === Number(stage.toolId));
              return (
                <li key={stage.localId}>
                  <span>{index + 1}. {tool?.name || "Tool"}</span>
                  <button type="button" className="link-button" onClick={() => setStages((current) => current.filter((item) => item.localId !== stage.localId))}>Remove</button>
                </li>
              );
            })}
          </ol>
        </Panel>
      ) : null}
      {step === 1 ? (
        <div className="stacked-panels">
          {stages.map((stage, index) => {
            const tool = tools.find((item) => item.id === Number(stage.toolId));
            return (
              <Panel title={`${index + 1}. ${tool?.name || "Tool"}`} key={stage.localId}>
                <ParameterFormGenerator
                  tool={tool}
                  values={stage.params}
                  projectFiles={files}
                  uploadState={uploading}
                  localId={stage.localId}
                  errors={fieldErrors[stage.localId]}
                  onUploadFile={upload}
                  onChange={(key, value) => updateStage(stage.localId, { params: { ...stage.params, [key]: value } })}
                />
              </Panel>
            );
          })}
        </div>
      ) : null}
      {step === 2 ? (
        <Panel title="Review">
          <ol className="run-order">
            {stages.map((stage, index) => {
              const tool = tools.find((item) => item.id === Number(stage.toolId));
              const filled = Object.entries(stage.params || {}).filter(([, value]) => value !== "" && value !== null && value !== undefined);
              return (
                <li key={stage.localId}>
                  <strong>{index + 1}. {tool?.name}</strong>
                  <div className="table-secondary">{filled.length ? filled.map(([key]) => key).join(", ") : "Defaults only"}</div>
                </li>
              );
            })}
          </ol>
        </Panel>
      ) : null}
      {step === 3 ? (
        <Panel title="Launch">
          <label className="checkbox-inline">
            <input type="checkbox" checked={pause} onChange={(event) => setPause(event.target.checked)} />
            Pause between stages
          </label>
          <p className="table-secondary">{stages.length} stage{stages.length === 1 ? "" : "s"} will be sent to pipeline #{pipelineId}.</p>
          <button type="button" className="btn btn-primary btn-md" disabled={busy || !stages.length} onClick={launch}>
            {busy ? "Launching..." : "Launch execution"}
          </button>
        </Panel>
      ) : null}
      <div className="page-actions">
        <button type="button" className="btn btn-secondary btn-md" disabled={step === 0} onClick={() => setStep((current) => Math.max(0, current - 1))}>Back</button>
        {step < STEPS.length - 1 ? (
          <button type="button" className="btn btn-primary btn-md" onClick={goNext}>Continue</button>
        ) : null}
      </div>
    </div>
  );
}

function serviceName(tool, serviceTypes) {
  return serviceTypes.find((item) => item.id === tool?.service_type_id)?.name || "";
}

function groupTools(tools, serviceTypes) {
  const groups = new Map();
  for (const tool of tools || []) {
    const name = serviceName(tool, serviceTypes) || "Tools";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(tool);
  }
  return [...groups.entries()].map(([name, list]) => ({ name, tools: list }));
}

function defaultParams(tool, projectFiles) {
  const params = {};
  for (const parameter of tool?.parameters || []) {
    if (parameter.is_output || parameter.name === "output_dir") continue;
    if (parameter.data_type === "bool") {
      params[parameter.name] = String(parameter.default_value).toLowerCase() === "true";
    } else if (parameter.default_value !== null && parameter.default_value !== undefined && parameter.default_value !== "") {
      params[parameter.name] = parameter.default_value;
    } else if (parameter.data_type === "file" || parameter.data_type === "directory") {
      const format = (parameter.format || "").toLowerCase();
      const match = (projectFiles || []).find((file) => !format || file.name.toLowerCase().endsWith(`.${format}`));
      params[parameter.name] = match?.absolute_path || "";
    } else {
      params[parameter.name] = "";
    }
  }
  return params;
}
