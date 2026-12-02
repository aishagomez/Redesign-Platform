#!/usr/bin/env python3
"""Build the auxiliary inputs that protein_ea actually reads.

protein_ea does not read a contact matrix, a distance matrix, or a
position-specific scoring matrix. ``prot_mut.prot_mut`` loads one TSV with
``pandas.read_csv(..., sep="\\t", index_col=0)`` and, if ``get_probabilities``
is called, looks up a row by the wild-type one-letter amino acid. The rows
and columns are the 20 standard amino acids. Nothing in that file is indexed
by PDB residue number, so the matrix does not have to match a structure.

The residue lists that must match a structure are the Rosetta
``interface_energy`` face files (``-face1`` / ``-face2``). Each line is

    <chain> <pdb residue number> <insertion code>

with ``_`` standing for a blank insertion code. See Rosetta
``interface_energy.cc`` ``load_set()``. ``prot_mut.getPositions`` then splits
the ligand face on the literal ``" _"`` and keeps the integers, in file order.

What this script can produce deterministically
----------------------------------------------
* ``matrix --blosum62`` writes the standard BLOSUM62 log-odds matrix in the
  TSV shape the loader accepts. These are scores, not probabilities, and the
  diagonal is the self-score. A protein-specific MSA matrix cannot be derived
  from a PDB; pass an alignment to ``matrix --msa``.
* ``matrix --msa`` counts ordered substitutions in a pre-aligned FASTA and
  writes row-normalized probabilities with the diagonal set to zero.
* ``faces`` lists residues that have at least one heavy atom within a cutoff
  of the partner chain. The default cutoff is 4.5 angstroms.
* ``prepare-complex`` copies selected chains to a protein-only PDB (no
  waters, ligands, hydrogens, or alternate conformers) and can rename chains.

Examples
--------
    python scripts/generate_ea_matrix.py matrix --blosum62 -o BLOSUM62.tsv
    python scripts/generate_ea_matrix.py matrix --msa homologs.fasta -o MSA_matrix.tsv
    python scripts/generate_ea_matrix.py prepare-complex \\
        --pdb 1BRS.pdb --keep A=A --keep D=B -o complex.pdb
    python scripts/generate_ea_matrix.py faces \\
        --pdb complex.pdb --partner-chain A --ligand-chain B \\
        --face1 faceA.txt --face2 faceB.txt
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from Bio.Align import substitution_matrices
from Bio.PDB import PDBIO, PDBParser, NeighborSearch
from Bio.PDB.Atom import Atom
from Bio.PDB.Chain import Chain
from Bio.PDB.Model import Model
from Bio.PDB.Residue import Residue
from Bio.PDB.Structure import Structure
from Bio.SeqIO.FastaIO import SimpleFastaParser

# Column order used by the checked-in matrices and by NCBI BLOSUM62.
AMINO_ACIDS = "ARNDCQEGHILKMFPSTWYV"
STANDARD_RESIDUES = {
    "ALA", "ARG", "ASN", "ASP", "CYS", "GLN", "GLU", "GLY", "HIS", "ILE",
    "LEU", "LYS", "MET", "PHE", "PRO", "SER", "THR", "TRP", "TYR", "VAL",
}
def write_score_matrix(path: Path, matrix: np.ndarray, order: str = AMINO_ACIDS) -> None:
    """Write a square amino-acid matrix as the TSV ``read_csv`` expects.

    The first header cell is empty, the remaining header cells and the row
    index are one-letter codes, and fields are separated by tabs. There is no
    comment line: ``pandas.read_csv`` would otherwise treat it as data.
    """
    if matrix.shape != (len(order), len(order)):
        raise ValueError(f"matrix shape {matrix.shape} does not match {len(order)} amino acids")
    lines = ["\t" + "\t".join(order)]
    for label, row in zip(order, matrix):
        cells = []
        for value in row:
            number = float(value)
            if number.is_integer():
                cells.append(str(int(number)))
            else:
                cells.append(f"{number:.6f}".rstrip("0").rstrip("."))
        lines.append(label + "\t" + "\t".join(cells))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def blosum62_matrix() -> np.ndarray:
    """Return BLOSUM62 log-odds (half-bit units) in ``AMINO_ACIDS`` order.

    Source: the BLOSUM62 matrix distributed with Biopython, which reproduces
    Henikoff & Henikoff, Proc. Natl. Acad. Sci. USA 89:10915-10919 (1992).
    """
    table = substitution_matrices.load("BLOSUM62")
    return np.array(
        [[int(table[row, column]) for column in AMINO_ACIDS] for row in AMINO_ACIDS],
        dtype=float,
    )


def read_alignment(path: Path) -> list[str]:
    """Read a FASTA alignment. Every sequence must have the same length."""
    with path.open() as handle:
        sequences = [str(sequence).upper() for _, sequence in SimpleFastaParser(handle)]
    if len(sequences) < 2:
        raise ValueError(f"{path} needs at least two aligned sequences")
    lengths = {len(sequence) for sequence in sequences}
    if len(lengths) != 1:
        raise ValueError(f"{path} is not an alignment: sequence lengths are {sorted(lengths)}")
    return sequences


def substitution_counts(sequences: list[str]) -> np.ndarray:
    """Count ordered amino-acid pairs observed down each alignment column.

    For every column and every ordered pair of distinct sequences, if both
    letters are standard amino acids, ``counts[from, to]`` is incremented.
    Gaps (``-``, ``.``, and anything outside the 20 amino acids) are ignored.
    Identities land on the diagonal; callers that want a mutation proposal
    matrix zero that diagonal and renormalize.
    """
    index = {amino_acid: i for i, amino_acid in enumerate(AMINO_ACIDS)}
    counts = np.zeros((len(AMINO_ACIDS), len(AMINO_ACIDS)), dtype=float)
    width = len(sequences[0])
    for column in range(width):
        letters = []
        for sequence in sequences:
            amino_acid = sequence[column]
            if amino_acid in index:
                letters.append(amino_acid)
        for i, source in enumerate(letters):
            for j, target in enumerate(letters):
                if i == j:
                    continue
                counts[index[source], index[target]] += 1
    return counts


def counts_to_probabilities(counts: np.ndarray, zero_diagonal: bool = True) -> np.ndarray:
    """Turn raw counts into per-row conditional probabilities.

    With ``zero_diagonal``, P(wild type | wild type) is removed and the row is
    renormalized over the other 19 amino acids. A row that then sums to zero
    stays zero; there is no pseudocount, because a pseudocount is a modeling
    choice this script does not invent.
    """
    matrix = counts.astype(float).copy()
    if zero_diagonal:
        np.fill_diagonal(matrix, 0.0)
    row_sums = matrix.sum(axis=1, keepdims=True)
    probabilities = np.zeros_like(matrix)
    np.divide(matrix, row_sums, out=probabilities, where=row_sums > 0)
    return probabilities


def _is_hydrogen(atom) -> bool:
    element = (atom.element or "").strip().upper()
    if element in {"H", "D"}:
        return True
    name = atom.get_name().strip().upper()
    return name.startswith("H") or (len(name) > 1 and name[0].isdigit() and "H" in name)


def _preferred_atom(candidates: list) -> object:
    """Pick one conformer: a blank altloc, otherwise the highest occupancy."""
    blank = [atom for atom in candidates if atom.get_altloc() in (" ", "")]
    if blank:
        return blank[0]
    return max(candidates, key=lambda atom: (atom.get_occupancy() or 0.0, atom.get_altloc() == "A"))


def prepare_complex(source: Path, destination: Path, chain_map: dict[str, str], remarks: list[str]) -> None:
    """Write a protein-only PDB containing ``chain_map`` (old id -> new id).

    Waters, other HETATM records, hydrogens, and extra alternate conformers
    are dropped. Residue numbers and insertion codes are preserved. Chains are
    written in the order given by ``chain_map``.
    """
    parser = PDBParser(QUIET=True)
    structure = parser.get_structure(source.stem, str(source))
    model = structure[0]
    missing = [chain_id for chain_id in chain_map if chain_id not in model]
    if missing:
        present = [chain.id for chain in model]
        raise ValueError(f"{source} has chains {present}; missing {missing}")

    cleaned = Structure("prepared")
    cleaned_model = Model(0)
    cleaned.add(cleaned_model)
    for old_id, new_id in chain_map.items():
        if new_id in {chain.id for chain in cleaned_model}:
            raise ValueError(f"chain id {new_id} is assigned more than once")
        new_chain = Chain(new_id)
        for residue in model[old_id]:
            if residue.id[0].strip() != "":
                continue
            if residue.get_resname() not in STANDARD_RESIDUES:
                continue
            grouped: dict[str, list] = {}
            for atom in residue:
                if _is_hydrogen(atom):
                    continue
                grouped.setdefault(atom.get_name(), []).append(atom)
            if not grouped:
                continue
            new_residue = Residue(residue.id, residue.get_resname(), residue.segid)
            for atom in grouped.values():
                chosen = _preferred_atom(atom)
                new_residue.add(Atom(
                    chosen.get_name(),
                    chosen.get_coord(),
                    chosen.get_bfactor(),
                    chosen.get_occupancy(),
                    " ",
                    chosen.get_fullname(),
                    chosen.get_serial_number(),
                    element=chosen.element,
                ))
            if "CA" not in new_residue:
                continue
            new_chain.add(new_residue)
        if len(new_chain) == 0:
            raise ValueError(f"chain {old_id} has no standard amino acids")
        cleaned_model.add(new_chain)

    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".tmp")
    writer = PDBIO()
    writer.set_structure(cleaned)
    writer.save(str(temporary))
    body = "\n".join(line.rstrip() for line in temporary.read_text(encoding="utf-8").splitlines())
    temporary.unlink()
    chain_note = ", ".join(f"{old}->{new}" for old, new in chain_map.items())
    header = [
        "HEADER    PROTEIN COMPLEX PREPARED FOR PROTEIN_EA",
        f"TITLE     SOURCE {source.name}; CHAINS {chain_note}",
    ]
    header.extend(_remark_lines(remarks))
    destination.write_text("\n".join(header) + "\n" + body + "\n", encoding="utf-8")


def _remark_lines(remarks: list[str]) -> list[str]:
    """Wrap remark text so each PDB record stays within 80 columns."""
    prefix = "REMARK   2 "
    width = 80 - len(prefix)
    lines = []
    for remark in remarks:
        words = remark.split()
        current = ""
        for word in words:
            if not current:
                current = word
            elif len(current) + 1 + len(word) <= width:
                current = f"{current} {word}"
            else:
                lines.append(prefix + current)
                current = word
        if current:
            lines.append(prefix + current)
    return lines


def _standard_residues(model, chain_id: str) -> list:
    if chain_id not in model:
        present = [chain.id for chain in model]
        raise ValueError(f"chain {chain_id} is not in the structure (found {present})")
    return [
        residue for residue in model[chain_id]
        if residue.id[0].strip() == "" and residue.get_resname() in STANDARD_RESIDUES
    ]


def interface_residues(structure, chain_a: str, chain_b: str, cutoff: float) -> tuple[list[tuple], list[tuple]]:
    """Return interface residues of ``chain_a`` and ``chain_b``.

    A residue is included when any of its non-hydrogen atoms is within
    ``cutoff`` angstroms of a non-hydrogen atom of the other chain. The
    result is sorted by residue number, then insertion code. That order is
    required for the ligand face: ``prot_problem.extract_mappings`` sorts the
    ligand residues by PDB number before building the sequence that ESM2
    indexes, while ``getPositions`` uses the face-file order as that index.
    """
    model = structure[0]
    residues_a = _standard_residues(model, chain_a)
    residues_b = _standard_residues(model, chain_b)
    atoms_b = [atom for residue in residues_b for atom in residue if not _is_hydrogen(atom)]
    if not atoms_b:
        raise ValueError(f"chain {chain_b} has no heavy atoms")
    search = NeighborSearch(atoms_b)
    hit_a: set[tuple] = set()
    hit_b: set[tuple] = set()
    for residue in residues_a:
        for atom in residue:
            if _is_hydrogen(atom):
                continue
            for neighbor in search.search(atom.get_coord(), cutoff):
                other = neighbor.get_parent()
                hit_a.add(_residue_key(chain_a, residue))
                hit_b.add(_residue_key(chain_b, other))
    return sorted(hit_a, key=_sort_key), sorted(hit_b, key=_sort_key)


def _residue_key(chain_id: str, residue) -> tuple:
    insertion = residue.id[2] if residue.id[2] not in (" ", "") else "_"
    return (chain_id, int(residue.id[1]), insertion)


def _sort_key(item: tuple) -> tuple:
    return (item[0], item[1], item[2])


def write_face(path: Path, residues: list[tuple]) -> None:
    """Write a Rosetta ``interface_energy`` face file, one residue per line."""
    if not residues:
        raise ValueError(f"refusing to write an empty face file to {path}")
    lines = [f"{chain} {number} {insertion}" for chain, number, insertion in residues]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def parse_keep(values: list[str]) -> dict[str, str]:
    mapping = {}
    for value in values:
        if "=" not in value:
            raise argparse.ArgumentTypeError(f"--keep expects OLD=NEW, got {value!r}")
        old, new = value.split("=", 1)
        if len(old) != 1 or len(new) != 1:
            raise argparse.ArgumentTypeError(f"chain ids must be one character, got {value!r}")
        mapping[old] = new
    if not mapping:
        raise argparse.ArgumentTypeError("at least one --keep OLD=NEW is required")
    return mapping


def command_matrix(args: argparse.Namespace) -> None:
    if args.blosum62 == bool(args.msa):
        raise SystemExit("choose exactly one of --blosum62 or --msa")
    if args.blosum62:
        matrix = blosum62_matrix()
    else:
        counts = substitution_counts(read_alignment(Path(args.msa)))
        matrix = counts if args.counts else counts_to_probabilities(counts, zero_diagonal=not args.keep_diagonal)
    write_score_matrix(Path(args.output), matrix)
    print(f"wrote {args.output} shape={matrix.shape}")


def command_faces(args: argparse.Namespace) -> None:
    parser = PDBParser(QUIET=True)
    structure = parser.get_structure("complex", args.pdb)
    partner, ligand = interface_residues(
        structure, args.partner_chain, args.ligand_chain, args.cutoff
    )
    write_face(Path(args.face1), partner)
    write_face(Path(args.face2), ligand)
    print(
        f"wrote {args.face1} ({len(partner)} residues) and "
        f"{args.face2} ({len(ligand)} residues) at cutoff {args.cutoff} A"
    )


def command_prepare(args: argparse.Namespace) -> None:
    chain_map = parse_keep(args.keep)
    remarks = [
        "Protein only: no water, ligand, hydrogen, or extra altloc.",
        "Residue numbers and insertion codes are unchanged.",
        "Blank altloc kept; else the highest-occupancy conformer.",
    ]
    if args.remark:
        remarks.extend(args.remark)
    prepare_complex(Path(args.pdb), Path(args.output), chain_map, remarks)
    print(f"wrote {args.output}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    subcommands = parser.add_subparsers(dest="command", required=True)

    matrix = subcommands.add_parser("matrix", help="write a 20x20 amino-acid TSV")
    matrix.add_argument("--blosum62", action="store_true", help="write BLOSUM62 log-odds")
    matrix.add_argument("--msa", help="FASTA alignment used to count substitutions")
    matrix.add_argument("--counts", action="store_true", help="with --msa, write raw counts instead of probabilities")
    matrix.add_argument("--keep-diagonal", action="store_true", help="with --msa probabilities, keep identity counts")
    matrix.add_argument("-o", "--output", required=True)
    matrix.set_defaults(func=command_matrix)

    faces = subcommands.add_parser("faces", help="write interface face files from a complex PDB")
    faces.add_argument("--pdb", required=True)
    faces.add_argument("--partner-chain", required=True)
    faces.add_argument("--ligand-chain", required=True)
    faces.add_argument("--cutoff", type=float, default=4.5, help="heavy-atom distance cutoff in angstroms (default 4.5)")
    faces.add_argument("--face1", required=True, help="partner / receptor face (Rosetta -face1)")
    faces.add_argument("--face2", required=True, help="ligand face (Rosetta -face2)")
    faces.set_defaults(func=command_faces)

    prepare = subcommands.add_parser("prepare-complex", help="write a protein-only PDB with renamed chains")
    prepare.add_argument("--pdb", required=True)
    prepare.add_argument("--keep", action="append", required=True, help="OLD=NEW chain id, repeatable, output order follows these flags")
    prepare.add_argument("--remark", action="append", default=[], help="extra REMARK text, repeatable")
    prepare.add_argument("-o", "--output", required=True)
    prepare.set_defaults(func=command_prepare)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    args.func(args)
    return 0


if __name__ == "__main__":
    sys.exit(main())
