import { ANSI_DIM, ANSI_CYAN, ANSI_GREEN, ANSI_MAGENTA, ANSI_BOLD, ANSI_RESET } from "./terminalSequences.ts";
export function highlightCodeBlock(code: string, language?: string, useColor = true): string {
  if (!useColor) {
    const langHeader = language ? "```" + language + "\n" : "```\n";
    return langHeader + code + "\n```";
  }
  const dim = ANSI_DIM;
  const cyan = ANSI_CYAN;
  const green = ANSI_GREEN;
  const magenta = ANSI_MAGENTA;
  const bold = ANSI_BOLD;
  const reset = ANSI_RESET;

  const lines = code.split("\n");
  const highlightedLines = lines.map((line) => {
    return line
      .replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, green + "$1" + reset)
      .replace(/(\/\/.*)/g, dim + "$1" + reset)
      .replace(/\b(\d+(?:\.\d+)?)\b/g, magenta + "$1" + reset)
      .replace(/\b(import|export|from|const|let|var|function|return|if|else|for|while|class|interface|type|async|await|try|catch|switch|case|default|break|continue|new|typeof|instanceof|void|null|undefined|true|false)\b/g, cyan + bold + "$1" + reset);
  });

  const langHeader = language ? dim + "```" + language + reset + "\n" : dim + "```" + reset + "\n";
  const langFooter = dim + "```" + reset;
  return langHeader + highlightedLines.join("\n") + "\n" + langFooter;
}
