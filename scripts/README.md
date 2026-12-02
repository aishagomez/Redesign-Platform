# Generating protein_ea inputs

`protein_ea` reads three auxiliary files from the scenario directory. Only the two face files are derived from a PDB. The matrix is not.

## What the matrix is

`workers/interaction-optimization-worker/protein_ea/prot_interface/prot_mutI.py` loads `MSA_matrix.tsv` with `pandas.read_csv(path, sep="\t", index_col=0)`. The row index is the wild-type one-letter code. The columns are the 20 amino acids, in the order `A R N D C Q E G H I L K M F P S T W Y V`. The values are numbers. `get_probabilities` returns every column whose value is at least the threshold (default `0`).

That is a global 20×20 substitution table. It is not a contact matrix, a distance matrix, or a position-specific scoring matrix, and its size does not depend on the PDB. The loader rejects comment lines, so the file has no `#` header.

Two things the current code does with it:

- The table is read when a `prot_mut` object is constructed. A missing or unreadable file stops the run.
- `get_probabilities` is not called anywhere. The mutation that is actually applied comes from ESM2 (`prot_esm2.py`), not from this table. The file still has to parse.

A substitution table cannot be computed from one PDB. Homolog sequences, or an explicit choice of a published matrix, are required. This script therefore does not invent one.

### BLOSUM62, when a general matrix is enough

BLOSUM62 (Henikoff & Henikoff, 1992) is a published log-odds matrix. It has the right shape and the loader accepts it. The numbers are scores, including negative scores, and the diagonal is the self-score rather than zero. `get_probabilities` would drop every negative score at the default threshold and would keep the wild type. Do not describe this file as an MSA of the protein being designed.

```bash
python scripts/generate_ea_matrix.py matrix --blosum62 \
  -o scripts/examples/BLOSUM62_matrix.tsv
```

### A matrix from an alignment

If you have a FASTA alignment of the protein being redesigned, the script counts ordered pairs of standard amino acids in each column, sets the diagonal to zero, and row-normalizes. The result is a conditional substitution probability, which matches the docstring of `get_probabilities`. There is no pseudocount. Pass `--counts` to write the raw counts instead.

```bash
python scripts/generate_ea_matrix.py matrix --msa homologs.fasta \
  -o MSA_matrix.tsv
```

## What the face files are

Rosetta `interface_energy` (`-face1`, `-face2`) reads one residue per line:

```text
A 102 _
B 35 _
```

The three fields are the chain id, the PDB residue number, and the insertion code. `_` means a blank insertion code. `prot_mut.getPositions` splits the ligand face on the two characters space-underscore and uses the residue numbers, in that order, as indexes into the sequence passed to ESM2. Write the ligand face in ascending residue-number order. The partner face is the receptor side of the same interface.

`faces` keeps every standard residue that has a non-hydrogen atom within `--cutoff` angstroms (default 4.5) of the other chain.

```bash
python scripts/generate_ea_matrix.py faces \
  --pdb complex.pdb --partner-chain A --ligand-chain B \
  --cutoff 4.5 --face1 faceA.txt --face2 faceB.txt
```

## Barnase–barstar files in this repository

The reference complex is PDB 1BRS. Chain A is barnase and chain D is the barstar bound to it. The prepared file renames chain D to B so it matches scenario 3 (`partners=A_B`, `ligand_chain=B`). Waters, the nucleotide ligand, hydrogens, and extra altlocs are removed. Residue numbers are kept.

```bash
curl -fsSL -o /tmp/1BRS.pdb https://files.rcsb.org/download/1BRS.pdb
python scripts/generate_ea_matrix.py prepare-complex \
  --pdb /tmp/1BRS.pdb --keep A=A --keep D=B \
  --remark "1BRS biological pair: barnase chain A, barstar chain D renamed to B." \
  -o "tests/scenarios/scenario 3 r+d+io/reference/1BRS_barnaseA_barstarB.pdb"
python scripts/generate_ea_matrix.py faces \
  --pdb "tests/scenarios/scenario 3 r+d+io/reference/1BRS_barnaseA_barstarB.pdb" \
  --partner-chain A --ligand-chain B --cutoff 4.5 \
  --face1 "tests/scenarios/scenario 3 r+d+io/protein_ea_inputs/faceA.txt" \
  --face2 "tests/scenarios/scenario 3 r+d+io/protein_ea_inputs/faceB.txt"
```

Those face residue numbers also exist on the unbound monomers used for docking: barnase from 1A2P chain A (residues 3–110) and barstar from 1A19 chain A (residues 1–89). GRAMM has to emit barnase as chain A and barstar as chain B, with those residue numbers, for the faces to address the docked complex. The scenario states that contract; this repository does not include a GRAMM run that demonstrates the chain ids.

`MSA_matrix.tsv` in that scenario was not regenerated. It is a copy of the global substitution table under `protein_ea/scenarios/test05/`, not an alignment of barnase or barstar. Replacing it would require an alignment.

Protein-only docking monomers, from the 1A2P and 1A19 files already in the repository:

```bash
python scripts/generate_ea_matrix.py prepare-complex \
  --pdb "tests/scenarios/scenario 3 r+d+io/1A2P.pdb" --keep A=A \
  --remark "Barnase, PDB 1A2P chain A, protein atoms only." \
  -o tests/docking/barnase_barstar/receptor_barnase.pdb
python scripts/generate_ea_matrix.py prepare-complex \
  --pdb "tests/scenarios/scenario 3 r+d+io/1A19.pdb" --keep A=A \
  --remark "Barstar C82A, PDB 1A19 chain A, protein atoms only." \
  -o tests/docking/barnase_barstar/ligand_barstar.pdb
```

Dependencies: `biopython` and `numpy`. The protein_ea worker reads the matrix with `pandas`, which is only needed to reproduce that load in a test.
