# Network access

By default the Web UI is reachable only on the same computer at `http://localhost:8765`.

To make it reachable from a trusted device on the same local network, use:

```bash
python pokeidle_farm_manager.py --listen --port 9020 --access-token a-long-random-secret
```

The server prints the complete address, including the token. Treat this address as private: people who can access it can ask this computer to launch a browser profile. Do not expose the tool to the public internet.
