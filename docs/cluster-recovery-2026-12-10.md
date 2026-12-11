# DrRomulusMBA cluster recovery

Deployed December 10, 2026 Central to project zrokjkfyetixkqhgpfyi. The administration dashboard calls generate-content-cluster v9. Database migration 20261211014403 adds a service-only table and two scoped functions. The published website and frontend were outside this release.

## Behavior

The generator reads the saved cluster, approved sources, existing site inventory, and active personal-brand master prompt. It checkpoints the six assignments before writing drafts. One invocation handles one plan or article. A DB lease prevents concurrent workers for the same cluster. The worker uses a 75-second stage deadline and 120-second lease. It can atomically insert one missing draft and record the corresponding checks. Existing IDs, article text, status, and editorial changes survive retries. A duplicate or unexpected slot stops for review without modifying those rows.

An admin can re-invoke the generator with the original clusterId to resume. The current dashboard has no Resume button. After an abrupt runtime stop, the claim becomes available when the lease expires. An ordinary invocation automatically continues between stages. The service role can set singleStep to true for a controlled test. That keeps the job at its saved checkpoint until the next invocation.

Draft citations must use a direct approved HTTPS page. Redirects, root URLs, failed responses, unrelated text, and unverified quantitative claims are screened out. The saved citation includes its exact draft claim, and a link is added beside that claim in the article or FAQ. Source relevance uses term and figure matching. Editorial review still checks meaning, authority and context. Automated fetching for wildcard source rules is limited to trusted hosts already in the site inventory. Forbes remains available to existing manual editors and is excluded from automated selection because staff authorship is not verified by this worker.

Metadata is derived from the finished draft. The private content_cluster_generation.draft_checks field records actual word count, metadata lengths, citations, related published links and FAQ count. The personal-branded schema has no per-article SEO score or cover alt field. Existing cover workflow generate-blog-image v4 still uses OpenAI gpt-image-1. The cluster generator uses the existing Gemini model chain. Image generation and actual-image alt text were outside the verified cluster-generation path. Existing editorial and publication gates still apply.

## Verified

- Strict TypeScript checks for the three Edge Function source files.
- Local Node tests for continuation, preserved approved, discarded and published drafts, duplicate claims, citation screening and real draft metrics.
- Local PostgreSQL and production rollback-tested SQL for lease contention, expiry, stale writer rejection, recovery from stage and dispatch failures, duplicate slots, immutable saved text, and draft-only writes.
- Production source readback matched all three deployed files. HTTP rejected unsigned and invalid-token requests with 401. Service role can run the SQL functions. Anonymous and authenticated roles cannot.
- Test transactions left zero fixture clusters. Readback showed 43 blog records and 58 Q&A records before and after. The existing cover function source and version were read back. A fresh authenticated Gemini run and an image render have not yet been performed.

## Rollback

The exact previous v8 entrypoint is in the sibling workspace rollback folder as generate-content-cluster-v8.ts. Its SHA-256 is a42ee884558a96a063c3226726b6016aa1df4ae3805007634683e6fb67590edd. If rolling the Edge Function back, keep the additive migration and saved plans in place. Do not invoke v8 on existing partial clusters because that function deletes saved drafts. Main remains c6ae41f20c0a75ec2e6d85784e7bcff3e5abe54b.
