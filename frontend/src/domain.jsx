import { useEffect, useMemo, useRef, useState } from "react";
import { bFactorRange, oneLetter, parsePdbChains } from "./pdb";
import { StatusBadge } from "./components";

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

const CHAIN_COLORS = ["#1f5f66", "#8a6232", "#3d6f9a", "#6b5b95", "#8f4d4d", "#3f6b4e"];

export function StructurePanel({ pdbText, fileName }) {
  const hostRef = useRef(null);
  const viewerRef = useRef(null);
  const [localPdb, setLocalPdb] = useState(null);
  const [exampleError, setExampleError] = useState("");
  const [viewerError, setViewerError] = useState("");
  const [colorMode, setColorMode] = useState("spectrum");
  const [representation, setRepresentation] = useState("cartoon");
  const [selection, setSelection] = useState(null);
  const text = pdbText || localPdb?.text || "";
  const name = pdbText ? fileName : localPdb?.name || fileName;
  const parsed = useMemo(() => parsePdbChains(text), [text]);
  const factors = useMemo(() => bFactorRange(text), [text]);

  function paint(viewer, nextSelection = selection) {
    if (!viewer) return;
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    viewer.setBackgroundColor(dark ? "#101012" : "#f4f4f5");
    const protein = representation === "surface"
      ? { surface: { opacity: 0.82 } }
      : { cartoon: {} };
    if (colorMode === "chain") {
      const chains = parsed.chains.map((chain) => chain.id);
      if (!chains.length) chains.push("A");
      chains.forEach((chain, index) => {
        const color = CHAIN_COLORS[index % CHAIN_COLORS.length];
        const style = representation === "surface"
          ? { surface: { opacity: 0.82, color } }
          : { cartoon: { color } };
        viewer.setStyle({ chain, hetflag: false }, style);
      });
    } else if (colorMode === "bfactor" && factors) {
      const scheme = { prop: "b", gradient: "roygb", min: factors.min, max: factors.max };
      viewer.setStyle({ hetflag: false }, representation === "surface"
        ? { surface: { opacity: 0.82, colorscheme: scheme } }
        : { cartoon: { colorscheme: scheme } });
    } else {
      viewer.setStyle({ hetflag: false }, representation === "surface"
        ? { surface: { opacity: 0.82, color: "spectrum" } }
        : { cartoon: { color: "spectrum" } });
    }
    viewer.setStyle({ hetflag: true }, { stick: { radius: 0.15 } });
    if (nextSelection) {
      viewer.addStyle(
        { chain: nextSelection.chain, resi: Number(nextSelection.resi) },
        { stick: { color: "#d7b56a", radius: 0.25 }, cartoon: { color: "#d7b56a" } },
      );
    }
    viewer.render();
    return protein;
  }

  useEffect(() => {
    if (!hostRef.current || !text) return undefined;
    let cancelled = false;
    setViewerError("");
    setSelection(null);

    (async () => {
      try {
        const mod = await import("3dmol");
        if (cancelled || !hostRef.current) return;
        const $3Dmol = mod.default || mod;
        const dark = document.documentElement.getAttribute("data-theme") === "dark";
        hostRef.current.innerHTML = "";
        const viewer = $3Dmol.createViewer(hostRef.current, {
          backgroundColor: dark ? "#101012" : "#f4f4f5",
          antialias: true,
        });
        viewerRef.current = viewer;
        viewer.addModel(text, "pdb");
        viewer.setClickable({}, true, (atom) => {
          if (!atom?.resi) return;
          setSelection({ chain: atom.chain || "A", resi: String(atom.resi), resName: atom.resn });
        });
        paint(viewer, null);
        viewer.zoomTo();
        viewer.rotate(78, "x");
        viewer.render();
      } catch (error) {
        if (!cancelled) setViewerError(error?.message || "The structure viewer could not start.");
      }
    })();

    return () => {
      cancelled = true;
      viewerRef.current = null;
      if (hostRef.current) hostRef.current.innerHTML = "";
    };
  }, [text]);

  useEffect(() => {
    if (!viewerRef.current) return;
    paint(viewerRef.current, selection);
  }, [colorMode, representation, selection, factors]);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      if (viewerRef.current) paint(viewerRef.current, selection);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, [selection, colorMode, representation]);

  async function loadExample() {
    setExampleError("");
    try {
      const response = await fetch("https://files.rcsb.org/download/1CRN.pdb");
      if (!response.ok) throw new Error(String(response.status));
      const body = await response.text();
      if (!body.includes("ATOM")) throw new Error("empty");
      setLocalPdb({ name: "1CRN.pdb", text: body });
    } catch {
      setExampleError("The example structure (1CRN) could not be loaded from RCSB.");
    }
  }

  function previewFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setLocalPdb({ name: file.name, text: String(reader.result || "") });
    reader.readAsText(file);
  }

  function resetView() {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.zoomTo();
    viewer.rotate(78, "x");
    viewer.render();
  }

  function savePng() {
    const canvas = hostRef.current?.querySelector("canvas");
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `${(name || "structure").replace(/\.pdb$/i, "")}.png`;
    link.click();
  }

  if (!text) {
    return (
      <div className="empty-state structure-empty">
        <p>No structure is available for this stage yet.</p>
        <div className="page-actions">
          <label className="btn btn-secondary btn-sm upload-button">
            Upload a .pdb
            <input type="file" accept=".pdb,chemical/x-pdb" hidden onChange={(event) => previewFile(event.target.files?.[0])} />
          </label>
          <button type="button" className="btn btn-primary btn-sm" onClick={loadExample}>Load example structure (1CRN)</button>
        </div>
        {exampleError ? <p>{exampleError}</p> : null}
      </div>
    );
  }

  const residueCount = parsed.chains.reduce((sum, chain) => sum + chain.residues.length, 0);

  return (
    <div className="structure-panel">
      <div className="structure-meta">
        <span>{name}</span>
        <span>{residueCount} residues</span>
        <span>{parsed.chains.length} chain{parsed.chains.length === 1 ? "" : "s"}</span>
        {parsed.ligands ? <span>{parsed.ligands} ligand{parsed.ligands === 1 ? "" : "s"}</span> : null}
      </div>
      <div className="viewer-controls">
        <label>
          Color
          <select value={colorMode} onChange={(event) => setColorMode(event.target.value)}>
            <option value="spectrum">Spectrum N to C</option>
            <option value="chain">By chain</option>
            <option value="bfactor" disabled={!factors}>B-factor / pLDDT</option>
          </select>
        </label>
        <button type="button" className="btn btn-secondary btn-sm" onClick={resetView}>Reset view</button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRepresentation((current) => current === "cartoon" ? "surface" : "cartoon")}>
          {representation === "cartoon" ? "Surface" : "Cartoon"}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={savePng}>PNG snapshot</button>
      </div>
      <div className="structure-view" ref={hostRef} />
      {viewerError ? <div className="table-secondary">{viewerError}</div> : null}
      <ColorLegend mode={colorMode} chains={parsed.chains} factors={factors} />
      <SequenceTrack
        chains={parsed.chains}
        selection={selection}
        onSelect={(residue) => setSelection(residue)}
      />
    </div>
  );
}

function ColorLegend({ mode, chains, factors }) {
  if (mode === "chain") {
    return (
      <div className="viewer-legend">
        {chains.map((chain, index) => (
          <span key={chain.id}>
            <i style={{ background: CHAIN_COLORS[index % CHAIN_COLORS.length] }} />
            Chain {chain.id}
          </span>
        ))}
      </div>
    );
  }
  if (mode === "bfactor" && factors) {
    return (
      <div className="viewer-legend">
        <span className="legend-scale">Low {factors.min.toFixed(1)}</span>
        <span className="legend-bar legend-bfactor" />
        <span className="legend-scale">High {factors.max.toFixed(1)}</span>
        <span>B-factor / pLDDT</span>
      </div>
    );
  }
  return (
    <div className="viewer-legend">
      <span className="legend-scale">N</span>
      <span className="legend-bar legend-spectrum" />
      <span className="legend-scale">C</span>
    </div>
  );
}

function SequenceTrack({ chains, selection, onSelect }) {
  if (!chains.length) return null;
  return (
    <div className="sequence-block">
      {chains.map((chain) => (
        <div className="sequence-chain" key={chain.id}>
          <div className="sequence-chain-label">Chain {chain.id}</div>
          <div className="seq-track">
            {chain.residues.map((residue, index) => {
              const position = index + 1;
              const selected = selection
                && selection.chain === chain.id
                && String(selection.resi) === String(residue.resSeq);
              return (
                <span className="seq-cell" key={`${chain.id}-${residue.resSeq}-${index}`}>
                  <span className="seq-ruler">{position === 1 || position % 10 === 0 ? position : ""}</span>
                  <button
                    type="button"
                    className={`seq-letter res-${residue.klass} ${selected ? "is-on" : ""}`}
                    title={`${residue.resName} ${residue.resSeq}`}
                    onMouseEnter={() => onSelect({ chain: chain.id, resi: residue.resSeq, resName: residue.resName })}
                    onFocus={() => onSelect({ chain: chain.id, resi: residue.resSeq, resName: residue.resName })}
                    onClick={() => onSelect({ chain: chain.id, resi: residue.resSeq, resName: residue.resName })}
                  >
                    {oneLetter(residue.resName)}
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
