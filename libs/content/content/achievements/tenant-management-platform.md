---
title: Tenant management platform, built solo in four weeks
summary: At the CTO's request, designed and built, on my own and with Claude, an internal application for provisioning Syntrix tenants and reporting their usage.
role: liveperson-principal-engineer
skills: [claude-code, gke, couchbase, auth, multi-tenant-saas, ci-cd, gitlab]
impact:
  - Built single-handedly in four weeks with Claude and deployed on GKE
  - Usage metrics across all tenants, filterable by region, tenant, and time period
metrics:
  - { label: Built solo in, value: "4 weeks" }
caseStudy: syntrix-concept-to-production
---

The application signs people in through company SSO and authorizes them per resource. It collects data from the
deployed Syntrix systems on a schedule, over secure machine-to-machine tokens, and stores it in Couchbase.
