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

const ONE_LETTER = {
  ALA: "A", ARG: "R", ASN: "N", ASP: "D", CYS: "C", GLN: "Q", GLU: "E", GLY: "G",
  HIS: "H", ILE: "I", LEU: "L", LYS: "K", MET: "M", PHE: "F", PRO: "P", SER: "S",
  THR: "T", TRP: "W", TYR: "Y", VAL: "V",
};

export function residueClass(name) {
  return RESIDUE_CLASS[name] || "other";
}

export function oneLetter(name) {
  return ONE_LETTER[name] || "X";
}

export function bFactorRange(pdbText) {
  let min = Infinity;
  let max = -Infinity;
  let count = 0;
  for (const line of String(pdbText || "").split(/\r?\n/)) {
    if (!line.startsWith("ATOM") && !line.startsWith("HETATM")) continue;
    const raw = line.slice(60, 66).trim();
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    count += 1;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (!count || max <= 0) return null;
  return { min, max, count };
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
