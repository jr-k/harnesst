"""Call this conversation's MCP tools from code.

Command line (every tool also has its own program next to this one):

    harnesst-tools list [--server NAME]
    harnesst-tools search WORDS...
    harnesst-tools help TOOL
    harnesst-tools call TOOL [--field value ... | JSON] [--pretty]
    TOOL [--field value ... | JSON] [--pretty]

String fields take their text as is. Numbers, booleans, null, arrays and
objects are JSON: --limit 5, --ids '[1,2]'. The whole input can also be one
JSON object, as the only argument or on stdin. A call prints the tool's JSON
result, or the text it returned, and exits 1 on error.

Python:

    import sys
    sys.path.insert(0, "/tmp/harnesst-tools")
    from harnesst_tools import ToolError, call

    rows = call("server_tool", query="open invoices", limit=50)

`call` returns the parsed JSON result, or the text, and raises `ToolError`
when the call fails. It is thread-safe, so independent calls can run in
parallel (concurrent.futures.ThreadPoolExecutor).
"""

import json
import os
import sys
import urllib.error
import urllib.request


ROOT = os.path.dirname(os.path.abspath(__file__))
# The backend bounds each call; this only stops a dead connection hanging.
HTTP_TIMEOUT_SECONDS = 900
_DESCRIPTION_WIDTH = 100


class ToolError(Exception):
    """A tool call that failed, or could not be made."""


def _load(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as handle:
        return json.load(handle)


def tools():
    """Every tool code mode offers in this run: name, server, description
    and input schema."""
    return _load("manifest.json")["tools"]


def find(name):
    for tool in tools():
        if tool["name"] == name:
            return tool
    raise ToolError(
        f"Unknown tool '{name}'. Run `harnesst-tools search <words>` to find one."
    )


def call(name, arguments=None, **fields):
    """Call a tool and return its result: parsed JSON, the text it returned,
    or its list of content blocks."""
    payload = dict(arguments or {})
    payload.update(fields)
    result = _post(name, payload)
    if not result.get("ok"):
        raise ToolError(result.get("error") or "The tool call failed.")
    return result.get("value")


def _post(name, arguments):
    session = _load("session.json")
    body = json.dumps({"tool": name, "arguments": arguments}).encode("utf-8")
    request = urllib.request.Request(
        session["url"],
        data=body,
        method="POST",
        headers={
            "Authorization": "Bearer " + session["token"],
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=HTTP_TIMEOUT_SECONDS) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        raise ToolError(f"{name}: {_http_detail(exc)}") from None
    except urllib.error.URLError as exc:
        raise ToolError(
            f"Cannot reach Harnesst at {session['url']}: {exc.reason}"
        ) from None


def _http_detail(exc):
    try:
        detail = json.loads(exc.read().decode("utf-8")).get("detail")
    except Exception:  # noqa: BLE001 — any unreadable body falls back to the status
        detail = None
    if isinstance(detail, str) and detail:
        return detail
    return f"HTTP {exc.code} {exc.reason}"


def _json_object(text):
    try:
        value = json.loads(text)
    except ValueError as exc:
        raise ToolError(f"The input is not valid JSON: {exc}") from None
    if not isinstance(value, dict):
        raise ToolError("The input must be a JSON object.")
    return value


def _declared_types(schema):
    if not isinstance(schema, dict):
        return []
    declared = schema.get("type")
    if isinstance(declared, str):
        return [declared]
    if isinstance(declared, list):
        return [item for item in declared if isinstance(item, str)]
    return []


def _coerce(key, value, schema):
    types = _declared_types(schema)
    if "string" in types:
        return value
    try:
        return json.loads(value)
    except ValueError:
        if types:
            raise ToolError(
                f"--{key} expects JSON ({' or '.join(types)}), got {value!r}."
            ) from None
        return value


def _parse_input(tool, argv):
    properties = (tool.get("input_schema") or {}).get("properties") or {}
    if not argv:
        if sys.stdin.isatty():
            return {}
        text = sys.stdin.read().strip()
        return _json_object(text) if text else {}
    if argv == ["-"]:
        return _json_object(sys.stdin.read())
    if len(argv) == 1 and argv[0].lstrip().startswith("{"):
        return _json_object(argv[0])
    fields = {}
    index = 0
    while index < len(argv):
        argument = argv[index]
        if not argument.startswith("--") or argument == "--":
            raise ToolError(
                f"Unexpected argument {argument!r}. Pass fields as --name value, "
                "or the whole input as one JSON object."
            )
        key, separator, value = argument[2:].partition("=")
        if not separator:
            if index + 1 >= len(argv):
                raise ToolError(f"--{key} needs a value.")
            index += 1
            value = argv[index]
        index += 1
        if key not in properties and key.replace("-", "_") in properties:
            key = key.replace("-", "_")
        fields[key] = _coerce(key, value, properties.get(key))
    return fields


def _write_result(result, pretty):
    if result.get("type") == "text":
        text = result.get("value") or ""
        sys.stdout.write(text if text.endswith("\n") else text + "\n")
        return
    json.dump(
        result.get("value"),
        sys.stdout,
        ensure_ascii=False,
        indent=2 if pretty else None,
    )
    sys.stdout.write("\n")


def _summary(tool):
    lines = (tool.get("description") or "").strip().splitlines()
    first = lines[0] if lines else ""
    if len(first) > _DESCRIPTION_WIDTH:
        first = first[: _DESCRIPTION_WIDTH - 3].rstrip() + "..."
    return f"{tool['name']}\t{tool.get('server') or ''}\t{first}"


def _list(argv):
    server = None
    if argv[:1] == ["--server"] and len(argv) > 1:
        server = argv[1]
    elif argv and argv[0].startswith("--server="):
        server = argv[0].partition("=")[2]
    for tool in tools():
        if server is None or tool.get("server") == server:
            sys.stdout.write(_summary(tool) + "\n")
    return 0


def _search(argv):
    words = [word.lower() for word in " ".join(argv).split() if word]
    if not words:
        raise ToolError("Usage: harnesst-tools search WORDS...")
    for tool in tools():
        haystack = " ".join(
            [tool["name"], tool.get("server") or "", tool.get("description") or ""]
        ).lower()
        if all(word in haystack for word in words):
            sys.stdout.write(_summary(tool) + "\n")
    return 0


def _help(name):
    tool = find(name)
    description = (tool.get("description") or "").strip() or "(no description)"
    schema = json.dumps(tool.get("input_schema") or {}, indent=2, ensure_ascii=False)
    program = os.path.join(ROOT, "bin", tool["name"])
    sys.stdout.write(
        f"{tool['name']}\nServer: {tool.get('server') or ''}\n\n{description}\n\n"
        f"Input schema:\n{schema}\n\n"
        f"Usage: {program} [--field value ... | JSON] [--pretty]\n"
    )
    return 0


def _call(name, argv):
    if argv in (["--help"], ["-h"]):
        return _help(name)
    tool = find(name)
    properties = (tool.get("input_schema") or {}).get("properties") or {}
    pretty = False
    if "pretty" not in properties:
        remaining = []
        for argument in argv:
            if argument == "--pretty":
                pretty = True
            else:
                remaining.append(argument)
        argv = remaining
    result = _post(name, _parse_input(tool, argv))
    if not result.get("ok"):
        raise ToolError(result.get("error") or "The tool call failed.")
    _write_result(result, pretty)
    return 0


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        sys.stdout.write(__doc__.strip() + "\n")
        return 0
    command, rest = argv[0], argv[1:]
    try:
        if command == "list":
            return _list(rest)
        if command == "search":
            return _search(rest)
        if command == "help" and len(rest) == 1:
            return _help(rest[0])
        if command == "call" and rest:
            return _call(rest[0], rest[1:])
        raise ToolError("Unknown command. Run `harnesst-tools --help`.")
    except ToolError as exc:
        sys.stderr.write(f"error: {exc}\n")
        return 1
    except BrokenPipeError:
        return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
