const EXCEPTION_MESSAGES = [
  [/no \.pdb file found/i, "No .pdb file was found in the workspace."],
  [/pdb source does not exist/i, "The PDB source was not found."],
  [/no such file or directory/i, "A required file was not found."],
  [/filenotfounderror/i, "A required file was not found."],
  [/permissionerror|permission denied/i, "The stage does not have permission to access a file."],
  [/timeouterror|soft time limit|timed out/i, "The stage ran out of time."],
  [/memoryerror|out of memory/i, "The stage ran out of memory."],
  [/connectionerror|connection refused|httperror/i, "The stage could not reach a required service."],
  [/jsondecodeerror|syntaxerror/i, "The stage input could not be parsed."],
  [/keyerror/i, "A required value was missing."],
  [/typeerror/i, "A value had the wrong type."],
  [/valueerror/i, "A value passed to this stage was not valid."],
  [/docker execution failed/i, "The stage container did not finish."],
  [/calledprocesserror|runtimeerror|oserror/i, "A program used by this stage exited with an error."],
];

export function friendlyErrorMessage(raw) {
  const text = String(raw || "").replace(/\\n/g, "\n").trim();
  if (!text) return "No error message was stored.";
  for (const [pattern, message] of EXCEPTION_MESSAGES) {
    if (pattern.test(text)) return message;
  }
  return "This stage failed.";
}
