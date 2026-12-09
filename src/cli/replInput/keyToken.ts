export type KeyToken =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "newline" }
  | { readonly type: "submit" }
  | { readonly type: "backspace" }
  | { readonly type: "delete" }
  | { readonly type: "left" }
  | { readonly type: "right" }
  | { readonly type: "up" }
  | { readonly type: "down" }
  | { readonly type: "home" }
  | { readonly type: "end" }
  | { readonly type: "tab" }
  | { readonly type: "pageUp" }
  | { readonly type: "pageDown" }
  | { readonly type: "scrollUp" }
  | { readonly type: "scrollDown" }
  | { readonly type: "clearLine" }
  | { readonly type: "killToEnd" }
  | { readonly type: "deleteWord" }
  | { readonly type: "sigint" }
  | { readonly type: "eof" };
