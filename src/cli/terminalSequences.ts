/** Shared terminal control sequences used by the CLI renderers and input readers. */
export const ESC = "\x1b";
export const CSI = `${ESC}[`;

export const BRACKETED_PASTE_START = `${CSI}200~`;
export const BRACKETED_PASTE_END = `${CSI}201~`;
export const BRACKETED_PASTE_START_LENGTH = BRACKETED_PASTE_START.length;
export const ENABLE_PROMPT_INPUT_MODES = `${CSI}?2004h${CSI}>1u${CSI}>4;1m`;
export const DISABLE_PROMPT_INPUT_MODES = `${CSI}<u${CSI}>4;0m${CSI}?2004l`;
const ENABLE_MOUSE_REPORTING = `${CSI}?1006h${CSI}?1000h`;
const DISABLE_MOUSE_REPORTING = `${CSI}?1000l${CSI}?1006l`;
export const ENTER_TUI_SCREEN = `${CSI}?1049h${CSI}?25l${CSI}?7l${CSI}2J${CSI}H${ENABLE_PROMPT_INPUT_MODES}${ENABLE_MOUSE_REPORTING}`;
export const EXIT_TUI_SCREEN = `${DISABLE_PROMPT_INPUT_MODES}${CSI}?7h${CSI}?25h${DISABLE_MOUSE_REPORTING}${CSI}?1049l`;
export const HIDE_CURSOR = `${CSI}?25l`;
export const SHOW_CURSOR = `${CSI}?25h`;
export const CLEAR_TO_END_OF_SCREEN = `${CSI}J`;
export const CLEAR_TO_END_OF_LINE = `${CSI}K`;
export const CLEAR_CURRENT_LINE = `${CSI}2K`;
export const ANSI_DIM = `${CSI}90m`;
export const ANSI_CYAN = `${CSI}36m`;
export const ANSI_GREEN = `${CSI}32m`;
export const ANSI_MAGENTA = `${CSI}35m`;
export const ANSI_BOLD = `${CSI}1m`;
export const ANSI_BOLD_CYAN = `${CSI}1;36m`;
export const ANSI_RESET = `${CSI}0m`;
export const TUI_DISABLED_ENV_VALUE = "0";
export const TUI_DISABLED_ENV_WORD = "false";
export const SGR_BOLD_CYAN = "1;36";
export const SGR_DIM = "90";
export const SGR_GREEN = "32";
export const SGR_YELLOW = "33";
export const SGR_WHITE = "37";
export const SGR_BOLD_WHITE = "1;37";
export const SGR_ITALIC_DIM = "3;90";
export const SGR_BOLD_MAGENTA = "1;35";
export const SGR_BOLD_GREEN = "1;32";
export const SGR_RED = "31";
export const SGR_BOLD_RED = "1;31";
export const SGR_CYAN = "36";
export const SGR_BOLD_YELLOW = "1;33";
export const SGR_NORMAL = "0";
export const CARRIAGE_RETURN = "\r";
export const NEWLINE = "\n";
export const CONTROL_BACKSPACE = "\x08";
export const CONTROL_DELETE = "\x7f";
export const CONTROL_HOME = "\x01";
export const CONTROL_END = "\x05";
export const CONTROL_CLEAR_LINE = "\x15";
export const CONTROL_KILL_TO_END = "\x0b";
export const CONTROL_DELETE_WORD = "\x17";
export const CONTROL_INTERRUPT = "\x03";
export const CONTROL_EOF = "\x04";
export const CONTROL_BELL = "\x07";
export const CONTROL_TAB = "\t";
export const INPUT_CTRL_C = CONTROL_INTERRUPT;
export const INPUT_ESCAPE = ESC;
export const ALT_ENTER_SUFFIXES = ["\r", "\n"] as const;
export const KEY_CTRL_C_CSI_U = `${CSI}99;5u`;
export const KEY_CTRL_C_CSI_U_RELEASE = `${CSI}99;5:3u`;
export const KEY_CTRL_C_CSI_U_MODIFIED = `${CSI}99;5:1u`;
export const KEY_CTRL_C_CSI_U_ALT_ENCODING = `${CSI}99:67;5u`;
export const KEY_CTRL_C_XTERM = `${CSI}27;5;99~`;
export const KEY_ENTER_CSI_U = `${CSI}13u`;
export const KEY_ENTER_CSI_U_EXPLICIT = `${CSI}13;1u`;
export const KEY_ENTER_XTERM = `${CSI}27;1;13~`;
export const KEY_SHIFT_ENTER_CSI_U = `${CSI}13;2u`;
export const KEY_SHIFT_ENTER_CSI_U_EVENT = `${CSI}13;2:1u`;
export const KEY_SHIFT_ENTER_TILDE = `${CSI}13;2~`;
export const KEY_SHIFT_ENTER_XTERM = `${CSI}27;2;13~`;
export const KEY_UP_ARROW = `${CSI}A`;
export const KEY_DOWN_ARROW = `${CSI}B`;
export const KEY_LEFT_ARROW = `${CSI}D`;
export const KEY_PAGE_UP = `${CSI}5~`;
export const KEY_PAGE_DOWN = `${CSI}6~`;
export const KEY_MOUSE_WHEEL_UP = `${CSI}<64;10;5M`;
export const KEY_MOUSE_WHEEL_DOWN = `${CSI}<65;10;5M`;
export const SGR_RED_SEQUENCE = `${CSI}31m`;
export const CLEAR_SCREEN = `${CSI}2J`;
export const OSC_TITLE_BELL = `${ESC}]0;pwned\x07`;

export const ANSI_CONTROL_SEQUENCE = /\x1b\[[0-9;?]*[a-zA-Z]/g;
export const ANSI_STYLE_AT_START = /^\x1b\[[0-9;]*m/;
export const ANSI_INTERRUPT_KEY = /^\x1b\[(?:99(?::\d*)*;5(?::([123]))?u|27;5;99~)/;
export const ANSI_PLAIN_CSI_ENTER_KEY = /^\x1b\[13(?:;1)?(?::\d+)?u/;
export const ANSI_MODIFIED_CSI_ENTER_KEY = /^\x1b\[13;(?:2|3|5|6)(?::\d+)?u/;
export const ANSI_MODIFIED_TILDE_ENTER_KEY = /^\x1b\[13;(?:2|3|5|6)~/;
export const ANSI_PLAIN_MODIFIED_ENTER_KEY = /^\x1b\[27;1;13~/;
export const ANSI_MODIFIED_ENTER_KEY = /^\x1b\[27;(?:2|3|5|6);13~/;
export const ANSI_SGR_MOUSE_EVENT = /\x1b\[<(\d+);\d+;\d+[Mm]/;
export const ANSI_CSI_KEY = /^\x1b\[([0-9;]*)([A-Za-z~])/;
export const ANSI_INCOMPLETE_CSI_SEQUENCE = /^\x1b\[[0-9;:?<>=]*[A-Za-z~]/;
export const ANSI_COMPLETE_SS3_SEQUENCE = /^\x1bO[\s\S]/;
export const TERMINAL_CONTROL_CHARACTERS = /[\x00-\x08\x0b-\x1f\x7f]/g;
export const ANSI_SS3_SEQUENCE_START = `${ESC}O`;

export function styleText(style: string, text: string): string {
  return `${CSI}${style}m${text}${CSI}0m`;
}

export function cursorUp(rows: number): string {
  return `${CSI}${rows}A`;
}

export function cursorDown(rows: number): string {
  return `${CSI}${rows}B`;
}

export function cursorColumn(column: number): string {
  return `${CSI}${column}G`;
}

export function cursorPosition(row: number, column: number): string {
  return `${CSI}${row};${column}H`;
}
