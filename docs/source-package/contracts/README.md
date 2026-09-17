# Contract status

The JSON schemas are valid structural envelopes, not complete endpoint or state-machine implementations. The architect must create concrete payload schemas, OpenAPI operation definitions, permission guards, time/epoch validation, and compatibility tests before application code relies on them. A JSON schema pass alone does not authorize a command. Do not expose signal command envelopes to a public client as permission to drive hardware.
