import { useEffect, useMemo, useRef, useState } from "react";
import { parsePdbChains } from "./pdb";
import { StatusBadge } from "./components";

export function stageMix(pipelines) {
  const counts = new Map();
  for (const row of pipelines || []) {
    const name = String(row.current_stage || "").trim();
    if (!name) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts.entries()].map(([name, count]) => ({ name, count }));
}

export function PhaseRail({ items }) {
  if (!items?.length) return null;
  return (
    <section className="phase-rail" aria-label="Pipelines by current stage">
      {items.map((item) => (
        <div className="phase-rail-item" key={item.name}>
          <div className="phase-rail-count">{item.count}</div>
          <div className="phase-rail-label">{item.name.replaceAll("_", " ")}</div>
        </div>
      ))}
    </section>
  );
}

export function StageTrack({ stages, activeId, onSelect }) {
  const ordered = [...(stages || [])].sort((a, b) => a.stage_order_index - b.stage_order_index);
  if (!ordered.length) return null;
  return (
    <ol className="stage-track">
      {ordered.map((stage, index) => {
        const active = stage.id === activeId;
        const order = Number.isFinite(stage.stage_order_index) ? stage.stage_order_index + 1 : index + 1;
        return (
          <li key={stage.id} className={`stage-track-item ${active ? "is-active" : ""}`}>
            <button type="button" className="stage-track-button" onClick={() => onSelect?.(stage.id)}>
              <span className="stage-track-index">{order}</span>
              <span className="stage-track-copy">
                <span className="stage-track-name">{stage.stage_name?.replaceAll("_", " ")}</span>
                <span className="stage-track-tool">{stage.tool}</span>
              </span>
              <StatusBadge status={stage.status} />
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function StructurePanel({ pdbText, fileName }) {
  const hostRef = useRef(null);
  const parsed = useMemo(() => parsePdbChains(pdbText), [pdbText]);
  const [viewerError, setViewerError] = useState("");

  useEffect(() => {
    if (!hostRef.current || !pdbText) return undefined;
    let cancelled = false;
    let viewer;
    setViewerError("");

    (async () => {
      try {
        const mod = await import("3dmol");
        if (cancelled || !hostRef.current) return;
        const $3Dmol = mod.default || mod;
        const dark = document.documentElement.getAttribute("data-theme") === "dark";
        hostRef.current.innerHTML = "";
        viewer = $3Dmol.createViewer(hostRef.current, {
          backgroundColor: dark ? "#101012" : "#f4f4f5",
          antialias: true,
        });
        viewer.addModel(pdbText, "pdb");
        viewer.setStyle({ hetflag: false }, { cartoon: { color: dark ? "#8fd0cb" : "#1f5f66" } });
        viewer.setStyle({ hetflag: true }, { stick: { radius: 0.16, color: dark ? "#e4c56a" : "#8a6232" } });
        viewer.zoomTo();
        viewer.rotate(78, "x");
        viewer.render();
      } catch (error) {
        if (!cancelled) setViewerError(error?.message || "The structure viewer could not start.");
      }
    })();

    return () => {
      cancelled = true;
      try {
        viewer?.clear();
      } catch {
        // The viewer may already have been torn down with its canvas.
      }
      if (hostRef.current) hostRef.current.innerHTML = "";
    };
  }, [pdbText]);

  if (!pdbText) {
    return <div className="empty-state">No PDB artifact on the selected stage yet.</div>;
  }

  const residueCount = parsed.chains.reduce((sum, chain) => sum + chain.residues.length, 0);

  return (
    <div className="structure-panel">
      <div className="structure-meta">
        <span>{fileName}</span>
        <span>{residueCount} residues</span>
        <span>{parsed.chains.length} chain{parsed.chains.length === 1 ? "" : "s"}</span>
        {parsed.ligands ? <span>{parsed.ligands} ligand{parsed.ligands === 1 ? "" : "s"}</span> : null}
      </div>
      <div className="structure-view" ref={hostRef} role="img" aria-label={`Cartoon view of ${fileName}`} />
      {viewerError ? <div className="table-secondary">{viewerError}</div> : null}
      <SequenceStrip chains={parsed.chains} />
    </div>
  );
}

function SequenceStrip({ chains }) {
  if (!chains.length) return null;
  return (
    <div className="sequence-block">
      <div className="sequence-legend">
        <span className="res res-hydrophobic">Hydrophobic</span>
        <span className="res res-polar">Polar</span>
        <span className="res res-positive">Positive</span>
        <span className="res res-negative">Negative</span>
        <span className="res res-special">Gly</span>
      </div>
      {chains.map((chain) => (
        <div className="sequence-chain" key={chain.id}>
          <div className="sequence-chain-label">Chain {chain.id}</div>
          <div className="sequence-row">
            {chain.residues.slice(0, 120).map((residue, index) => (
              <span
                className={`res res-${residue.klass}`}
                key={`${chain.id}-${residue.resSeq}-${index}`}
                title={`${residue.resName} ${residue.resSeq}`}
              >
                {residue.resName}
              </span>
            ))}
            {chain.residues.length > 120 ? (
              <span className="sequence-more">+{chain.residues.length - 120}</span>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}
