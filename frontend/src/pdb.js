const RESIDUE_CLASS = {
  ALA: "hydrophobic",
  VAL: "hydrophobic",
  LEU: "hydrophobic",
  ILE: "hydrophobic",
  MET: "hydrophobic",
  PHE: "hydrophobic",
  TRP: "hydrophobic",
  PRO: "hydrophobic",
  GLY: "special",
  SER: "polar",
  THR: "polar",
  CYS: "polar",
  TYR: "polar",
  ASN: "polar",
  GLN: "polar",
  LYS: "positive",
  ARG: "positive",
  HIS: "positive",
  ASP: "negative",
  GLU: "negative",
};

export function residueClass(name) {
  return RESIDUE_CLASS[name] || "other";
}

export function isPdbName(name) {
  return /\.pdb$/i.test(name || "");
}

export function parsePdbChains(pdbText) {
  const chains = new Map();
  const seen = new Set();
  let ligands = 0;
  const ligandSeen = new Set();

  for (const line of String(pdbText || "").split(/\r?\n/)) {
    const isAtom = line.startsWith("ATOM");
    const isHet = line.startsWith("HETATM");
    if (!isAtom && !isHet) continue;
    const atom = line.slice(12, 16).trim();
    const resName = line.slice(17, 20).trim();
    const chain = (line.slice(21, 22) || "A").trim() || "A";
    const resSeq = line.slice(22, 26).trim();
    const icode = line.slice(26, 27);
    if (isHet && resName !== "HOH") {
      const ligandKey = `${chain}:${resName}:${resSeq}:${icode}`;
      if (!ligandSeen.has(ligandKey)) {
        ligandSeen.add(ligandKey);
        ligands += 1;
      }
      continue;
    }
    if (atom !== "CA") continue;
    const key = `${chain}:${resSeq}:${icode}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!chains.has(chain)) chains.set(chain, []);
    chains.get(chain).push({
      resName,
      resSeq,
      klass: residueClass(resName),
    });
  }

  return {
    chains: [...chains.entries()].map(([id, residues]) => ({ id, residues })),
    ligands,
  };
}
