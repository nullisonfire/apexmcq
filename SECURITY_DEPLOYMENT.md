# Security deployment notes

## Client IP attribution

The API records the address resolved by `resolveClientIp()` in security events, sessions, devices, and hijack incidents. When the Node process is reached directly, that address is the TCP peer address. When the app is behind a reverse proxy, the TCP peer may be the proxy or hosting edge rather than the visitor.

Configure proxy trust at deployment; do not blindly trust forwarded headers from the public internet:

- **Direct Node deployment:** leave `TRUSTED_PROXY_HOPS` unset (or set it to `0`). The app uses the socket peer address.
- **One trusted reverse proxy** that overwrites/appends `X-Forwarded-For`: set `TRUSTED_PROXY_HOPS=1`.
- **Cloudflare:** when the origin is reachable only through Cloudflare, set `TRUSTED_PROXY_HOPS=1` and `TRUSTED_CF_PROXY=true`. Restrict origin access to Cloudflare's published proxy ranges at the network/firewall layer.
- **Google Cloud Run / Google Front End:** the resolver recognizes the managed proxy headers automatically. If you have an additional proxy in front, configure and test the actual hop chain before changing the hop count.

Never set a positive proxy-hop count unless the Node service is protected so clients cannot connect directly and forge those headers. Do not set Express `trust proxy` to `true` as a substitute for a known proxy topology.

For local development at `127.0.0.1`, the recorded address will correctly be loopback; a local browser does not expose the computer's public WAN address to a server listening on localhost.

## Device recognition and session risk

The device key is generated in the browser and stored in IndexedDB. It identifies a browser profile/device installation, not immutable physical hardware. Clearing site data, changing browser profiles, or reinstalling a browser can produce a new device identity. A previously trusted account signing in with a new device key is now flagged for step-up review even when its IP address matches a known network. A mobile-network/VPN IP change remains a risk signal, not proof of hijacking by itself.

Raw IP addresses are sensitive personal data. Restrict security-console access, define a retention period appropriate to your jurisdiction, and avoid exposing IP history to ordinary support staff.
