---
title: "The command after -c is still an option"
date: "2026-12-23"
tags: ["shell", "processes", "node", "python", "kiro-cli"]
excerpt: "Run sh -c with text that starts with - or + and the shell reads it as its own options. It can print half a UTF-8 character, crash Python's text mode, or run the next argument as the script. A leading space fixes it in every shell I tried; -- breaks fish."
---

Kiro CLI hands a `!` line to your shell after `-c`. Until [3.10.2](https://kiro.dev/changelog/cli/3-10-2/), a line that started with `-` or `+` never ran as a command: the shell read it as its own options. With bash, `bash -c '-Ɋ'` gets this far:

```
bash: -\xC9: invalid option
```

`Ɋ` is two bytes in UTF-8, `C9 8A`. bash names the bad option by its first byte, so the error line holds half a character, and anything that decodes it as UTF-8 shows U+FFFD. The same trap waits in any code that hands text to a shell after `-c`, including Node's `shell: true` and Python's `shell=True`.

## `-c` takes no argument

It is natural to read `sh -c TEXT` as an option with its value, the way `grep -e PATTERN` works. POSIX does not define it that way. The [`sh` synopsis](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/sh.html) is:

```
sh -c [-abCefhimnuvx] [-o option]... [+abCefhimnuvx] [+o option]...
      command_string [command_name [argument...]]
```

`-c` is a flag that says "read commands from the `command_string` operand". Options may follow it, and the command string is the first word that is not an option. `+` counts as an option prefix too: `+x` turns `-x` off. So `sh -c -x` is the flag `-c`, the option `-x`, and no command string.

I ran `$SH -c "$TEXT"` with each shell installed on a Linux box, plus dash and BusyBox ash in containers. The exit codes:

```
text   bash 5.2   zsh 5.9   ksh 93u+   dash 0.5.12   ash (BusyBox 1.38)
-x     2          1         2          2             2
+x     2          1         2          2             2
-Ɋ     2          1         2          2             2
```

bash reports "-c: option requires an argument", dash and ash "-c requires an argument", zsh "string expected after -c". With `-Ɋ`, bash, ksh, dash and ash each print the lone byte `C9` in their error. zsh prints `É`, which is U+00C9: it turned the byte into a different, valid character. `/bin/sh` here is bash, so `sh` behaves the same as `bash`.

zsh has one more surprise. `zsh -c --version` prints zsh's version and exits 0. A caller that checks only the exit status thinks the command ran.

## When the options parse, the next word runs

An error is the good outcome. When the text is a valid option and another argument follows it, that argument becomes the command string. This runs `echo` with tracing on in bash, zsh, ksh and dash:

```sh
sh -c -x 'echo second-arg-ran' name
# + echo second-arg-ran
# second-arg-ran
```

A following argument is common. To pass arguments to a script without quoting them into it, you write `sh -c "$script" sh "$@"`, as [Who gets the Ctrl+C](/blog/who-gets-the-ctrl-c/) did. If `$script` is `-x`, the word `sh` becomes the command, so the shell starts another shell. With stdin at `/dev/null`, all four shells traced the command `sh` and exited 0.

Python's documented list form does the same thing. With `shell=True`, `Popen` runs the equivalent of `['/bin/sh', '-c', args[0], args[1], ...]` ([subprocess docs](https://docs.python.org/3/library/subprocess.html#popen-constructor)), so a first item that looks like an option lets the second item run:

```python
subprocess.run(["-x", "echo from the second item"], shell=True)
# + echo from the second item
# from the second item
```

Node's `exec` and `spawn(command, { shell: true })` build `/bin/sh -c command` and pass no extra words, so they fail with exit 2. They don't run anything else.

## Half a character breaks the caller

The error line itself causes a second bug. Node with `encoding: "utf8"` turns the lone `C9` into U+FFFD: `/bin/sh: -�: invalid option`. Python with `text=True` does not get that far:

```
UnicodeDecodeError: 'utf-8' codec can't decode byte 0xc9 in position 10: invalid continuation byte
```

`subprocess.run` raises, so the caller never sees the exit status or the message. A shell's error messages are bytes, and they can end in the middle of a character. Decode a child's stderr with `errors="replace"` in Python, or keep the raw `Buffer` in Node, if you plan to show the user what went wrong.

## `--` works until the shell is fish

POSIX shells follow the [utility syntax guidelines](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap12.html#tag_12_02), and guideline 10 makes `--` the end of options. `sh -c -- -x` treats `-x` as a command name in bash, zsh, ksh, dash and ash: each reports that `-x` was not found and exits 127.

That is the right fix when your code always runs `/bin/sh`. A terminal app that runs the user's `$SHELL` can't assume a POSIX shell. In fish, `-c` does take an argument ([fish docs](https://fishshell.com/docs/current/cmds/fish.html): `-c COMMAND`). So `fish -c -x` already runs `-x` as a command. Adding `--` breaks it. In fish 4.8.1:

```
fish -c -- 'echo hi'   # fish: Unknown command: --   (exit 127)
fish -c -- -x          # fish: -x: unknown option    (exit 1)
```

A leading space works in all six shells I tried. Option parsing looks only at whether the word starts with `-` or `+`, and the space is not part of the command once the shell parses the string. `$SH -c ' -x'` reports that `-x` is not a command in all six shells, and `fish -c ' echo hi'` prints `hi`.

```ts
import { spawn } from "node:child_process";

// Text after -c is in option position. A leading space moves it out in
// every shell I tried; `--` would itself become the command under fish.
function shellText(command: string): string {
  return /^[-+]/.test(command) ? ` ${command}` : command;
}

export function runLine(line: string) {
  const shell = process.env.SHELL ?? "/bin/sh";
  return spawn(shell, ["-c", shellText(line)], { stdio: "inherit" });
}
```

With bash, zsh and ksh, `-x`, `+x` and `--version` each come back as "not found" with exit 127, and `echo ok` still prints `ok`. The same space works for Python's `shell=True` and Node's `exec`, where you can't add `--` because the library builds the argument list.
