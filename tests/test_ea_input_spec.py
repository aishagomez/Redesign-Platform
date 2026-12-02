"""Checks for the protein_ea inputs that can be derived without a new MSA.

The loader contract copied here is the one in
``prot_mutI.prot_mut.__init__`` and ``prot_mut.getPositions``.
"""

from __future__ import annotations

import importlib.util
import re
import tempfile
import unittest
from pathlib import Path

import pandas as pd
from Bio.Align import substitution_matrices
from Bio.PDB import PDBParser

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "generate_ea_matrix.py"
SCENARIO = ROOT / "tests" / "scenarios" / "scenario 3 r+d+io"
COMPLEX = SCENARIO / "reference" / "1BRS_barnaseA_barstarB.pdb"
FACE_A = SCENARIO / "protein_ea_inputs" / "faceA.txt"
FACE_B = SCENARIO / "protein_ea_inputs" / "faceB.txt"
MATRIX = SCENARIO / "protein_ea_inputs" / "MSA_matrix.tsv"
BLOSUM = ROOT / "scripts" / "examples" / "BLOSUM62_matrix.tsv"
RECEPTOR = ROOT / "tests" / "docking" / "barnase_barstar" / "receptor_barnase.pdb"
LIGAND = ROOT / "tests" / "docking" / "barnase_barstar" / "ligand_barstar.pdb"
ORDER = "ARNDCQEGHILKMFPSTWYV"

spec = importlib.util.spec_from_file_location("generate_ea_matrix", SCRIPT)
generator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(generator)


def face_numbers(path: Path) -> list[tuple[str, int]]:
    """Same split ``prot_mut.getPositions`` uses, keeping the chain letter too."""
    text = path.read_text(encoding="utf-8")
    rows = []
    for chunk in text.split(" _"):
        chain = re.search(r"([A-Za-z])", chunk)
        numbers = re.findall(r"\d+", chunk)
        if chain and numbers:
            rows.append((chain.group(1), int(numbers[0])))
    return rows


def residue_numbers(path: Path, chain_id: str) -> set[int]:
    structure = PDBParser(QUIET=True).get_structure("s", str(path))
    return {residue.id[1] for residue in structure[0][chain_id].get_residues()}


class MatrixFormatTest(unittest.TestCase):
    def test_blosum62_matches_the_loader_and_biopython(self):
        # prot_mutI.py line 62: pd.read_csv(..., sep='\t', index_col=0)
        frame = pd.read_csv(BLOSUM, sep="\t", index_col=0)
        self.assertEqual(list(frame.index), list(ORDER))
        self.assertEqual(list(frame.columns), list(ORDER))
        published = substitution_matrices.load("BLOSUM62")
        for row in ORDER:
            for column in ORDER:
                self.assertEqual(int(frame.loc[row, column]), int(published[row, column]))
        # The lookup used by get_probabilities: a row keyed by one letter.
        row = frame.loc["A"]
        kept = [column for column in frame.columns if row[column] >= 0]
        self.assertIn("A", kept)
        self.assertNotIn("R", kept)

    def test_existing_scenario_matrix_parses_but_is_not_blosum_or_a_probability(self):
        frame = pd.read_csv(MATRIX, sep="\t", index_col=0)
        self.assertEqual(frame.shape, (20, 20))
        self.assertEqual(set(frame.index), set(ORDER))
        self.assertTrue((frame.to_numpy(dtype=float).diagonal() == 0).all())
        row_sums = frame.to_numpy(dtype=float).sum(axis=1)
        self.assertFalse((abs(row_sums - 1) < 1e-6).all())
        blosum = pd.read_csv(BLOSUM, sep="\t", index_col=0)
        self.assertFalse(frame.equals(blosum))

    def test_msa_probabilities_are_row_normalized_with_a_zero_diagonal(self):
        alignment = tempfile.NamedTemporaryFile("w", suffix=".fasta", delete=False)
        # Columns: AAA, CCR, DDD, EEE. Only the second column varies.
        alignment.write(">a\nACDE\n>b\nACDE\n>c\nARDE\n")
        alignment.close()
        try:
            counts = generator.substitution_counts(generator.read_alignment(Path(alignment.name)))
            probabilities = generator.counts_to_probabilities(counts)
        finally:
            Path(alignment.name).unlink()
        self.assertEqual(probabilities.shape, (20, 20))
        self.assertTrue((probabilities.diagonal() == 0).all())
        for conserved in "ADE":
            self.assertEqual(probabilities[ORDER.index(conserved)].sum(), 0)
        cysteine = probabilities[ORDER.index("C")]
        arginine = probabilities[ORDER.index("R")]
        self.assertAlmostEqual(cysteine.sum(), 1.0)
        self.assertAlmostEqual(cysteine[ORDER.index("R")], 1.0)
        self.assertAlmostEqual(arginine.sum(), 1.0)
        self.assertAlmostEqual(arginine[ORDER.index("C")], 1.0)


class FaceAndStructureTest(unittest.TestCase):
    def test_committed_faces_match_a_fresh_4_5_angstrom_interface(self):
        structure = PDBParser(QUIET=True).get_structure("complex", str(COMPLEX))
        partner, ligand = generator.interface_residues(structure, "A", "B", 4.5)
        with tempfile.TemporaryDirectory() as directory:
            face1 = Path(directory) / "faceA.txt"
            face2 = Path(directory) / "faceB.txt"
            generator.write_face(face1, partner)
            generator.write_face(face2, ligand)
            self.assertEqual(face1.read_text(encoding="utf-8"), FACE_A.read_text(encoding="utf-8"))
            self.assertEqual(face2.read_text(encoding="utf-8"), FACE_B.read_text(encoding="utf-8"))

    def test_faces_address_the_complex_and_the_unbound_monomers(self):
        partner = face_numbers(FACE_A)
        ligand = face_numbers(FACE_B)
        self.assertEqual([chain for chain, _ in partner], ["A"] * len(partner))
        self.assertEqual([chain for chain, _ in ligand], ["B"] * len(ligand))
        self.assertEqual([number for _, number in partner], sorted(number for _, number in partner))
        self.assertEqual([number for _, number in ligand], sorted(number for _, number in ligand))
        self.assertNotIn(148, [number for _, number in partner])
        self.assertNotIn("C", {chain for chain, _ in partner + ligand})

        complex_a = residue_numbers(COMPLEX, "A")
        complex_b = residue_numbers(COMPLEX, "B")
        self.assertTrue({number for _, number in partner} <= complex_a)
        self.assertTrue({number for _, number in ligand} <= complex_b)
        # Unbound monomers keep their own chain id (both are chain A).
        self.assertTrue({number for _, number in partner} <= residue_numbers(RECEPTOR, "A"))
        self.assertTrue({number for _, number in ligand} <= residue_numbers(LIGAND, "A"))
        # Canonical barnase-barstar contacts, present as a sanity check.
        self.assertTrue({27, 59, 73, 102} <= {number for _, number in partner})
        self.assertTrue({35, 39, 76} <= {number for _, number in ligand})
        # 1A19 is the C82A mutant; 82 is outside this interface.
        self.assertNotIn(82, {number for _, number in ligand})

    def test_prepared_pdbs_are_protein_only_and_closed(self):
        for path, chains in (
            (COMPLEX, {"A": 108, "B": 87}),
            (RECEPTOR, {"A": 108}),
            (LIGAND, {"A": 89}),
        ):
            lines = path.read_text(encoding="utf-8").splitlines()
            self.assertTrue(lines[-1].startswith("END"), path)
            self.assertTrue(any(line.startswith("ATOM  ") for line in lines), path)
            self.assertFalse(any(line.startswith("HETATM") for line in lines), path)
            self.assertTrue(all(len(line) <= 80 for line in lines), path)
            structure = PDBParser(QUIET=True).get_structure(path.stem, str(path))
            found = {}
            for chain in structure[0]:
                residues = list(chain.get_residues())
                found[chain.id] = len(residues)
                for residue in residues:
                    self.assertEqual(residue.id[0], " ")
                    atoms = {atom.get_name().strip() for atom in residue}
                    self.assertTrue({"N", "CA", "C", "O"} <= atoms, (path, residue.id))
                    for atom in residue:
                        self.assertIn(atom.get_altloc(), (" ", ""))
                        self.assertNotEqual((atom.element or "").strip(), "H")
            self.assertEqual(found, chains)


if __name__ == "__main__":
    unittest.main()
