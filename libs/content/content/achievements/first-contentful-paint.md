---
title: First Contentful Paint from 45 seconds to 3
summary: Diagnosed and remediated critical performance bottlenecks, cutting First Contentful Paint by 93%.
role: liveperson-principal-engineer
skills: [javascript, monitoring, sentry, vue, web-performance]
impact:
  - Reduced First Contentful Paint from 45 seconds to 3 seconds
  - A 93% improvement in user-perceived speed
metrics:
  - { label: First Contentful Paint, value: "45 s → 3 s" }
  - { label: Faster, value: "93%" }
featured: true
---

I diagnosed the 45-second First Contentful Paint and designed the fix plan the team implemented.

- **Frontend:** lazy-loaded the micro-frontends, deferred non-critical assets to the end of the page, and removed
  duplicate downloads.
- **Backend:** parallelized the startup requests and served only the micro-frontends each user's permissions allow.
