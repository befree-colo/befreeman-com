---
title: Taking Syntrix from concept to production
summary: As one of the founding architects and lead engineers, I helped take an AI agent simulation platform from first concept to a multi-region production launch in five months.
role: liveperson-principal-engineer
achievements: [ai-simulation-platform, syntrix-auth-and-deployment, tenant-management-platform]
---

## Problem

AI agents can be confidently wrong. Customers needed to measure an agent's accuracy, tone, and guardrail adherence before
real customers were affected.

## Approach

We worked as a small, startup-style team, partnering closely with product leaders.

- **Prototype first.** We used Claude Code and Claude Design to build high-fidelity prototypes, validated the workflows
  with stakeholders, and evolved the winners into production code.
- **Multi-tenant from the start.** I designed tenant-based authentication with Auth0 for users and machine-to-machine
  access.
- **Highly available.** I wrote the Helm charts that deploy Syntrix to multiple GKE regions.
- **The product itself.** I owned the user experience, including the LLM-powered persona assistant, and our team built
  the NestJS library backend that manages personas, scenarios, and simulations.
- **Tenant management.** Afterwards, at the CTO's request, I built an internal tenant-management platform on my own in four weeks, for
  provisioning tenants and reporting their usage.

## Outcome

- Syntrix reached production in five months.
- We shipped 10 releases after launch, delivering about 24 field and customer requests.
- Syntrix grew to over 20 customers worldwide in less than a year, including paid commercial deals.
- In a UK gaming brand's pilot, agents trained with Syntrix ramped up 3 weeks faster and NPS rose 24 points.
