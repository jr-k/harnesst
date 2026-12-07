"""Code mode: a run's MCP tools as programs in its sandbox.

`sandbox.py` lays the client and one program per tool out on the sandbox
disk; `router.py` + `relay.py` take the calls those programs make; `bridge.py`
answers them from the worker executing the run, over its live MCP sessions.
"""
