export function highlightCodeBlock(code: string, language?: string, useColor = true): string {
  if (!useColor) {
    const langHeader = language ? "```" + language + "\n" : "```\n";
    return langHeader + code + "\n```";
  }
  const dim = "\x1b[90m";
  const cyan = "\x1b[36m";
  const green = "\x1b[32m";
  const magenta = "\x1b[35m";
  const bold = "\x1b[1m";
  const reset = "\x1b[0m";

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
