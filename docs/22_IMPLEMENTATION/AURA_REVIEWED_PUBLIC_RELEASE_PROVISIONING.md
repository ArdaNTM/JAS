# Reviewed public release metadata provisioning

Standard AURA startup does not invoke this trusted hook. It adds no
route, scheduled task, background process, or default authorization.

A future reviewed local-only composition must authenticate `local_owner`,
then call `compose_reviewed_public_research(..., enabled=True)` with the same
Kernel and Gateway, an operator-managed absolute SQLite path, and the exact
legacy `PermissionPolicy` already independently installed in that Engine:
principal `local_owner`, capability and operation
`public.release.metadata.read`, scope `public-release-metadata`,
authorization level `READ`, decision `ALLOW`. A separately configured
enterprise policy bundle must allow this scope too. Use its existing digest
pin at deployment. A bundle ALLOW alone never supplies the legacy grant.
The standard bootstrap currently has no independent loader for that grant.
Changing environment variables alone cannot enable this hook. Remote storage
remains ineligible.

Registration is inert. The authorized local integration must explicitly
enqueue a fixed topic and call `run_once`, which uses the existing Gateway.
This reads public metadata only, as untrusted evidence. It does not fetch
assets, apply proposals, install software, or use account credentials.
