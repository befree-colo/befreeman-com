---
title: IDPA primary UI - Product of the Year
summary: Lead developer for the Integrated Data Protection Appliance's primary UI, which helped the product win Product of the Year.
role: dell-emc-senior-principal-engineer
skills: [agile, javascript, stream-processing, angular, spring-boot, mongodb, rabbitmq, actor-model, akka, java, java-concurrency, ci-cd, jenkins]
impact:
  - Designed and built a user-customizable dashboard that an external analyst called "Mind Blowing"
  - Contributed to the product winning "Product of the Year"
  - Scaled event monitoring to process more than 100,000 jobs per hour
metrics:
  - { label: Jobs monitored per hour, value: "100,000+" }
featured: true
---

The dashboard let users add, remove, and rearrange widgets, and it saved each user's layout.

On the backend, we moved event monitoring from JavaScript to Java, with Akka actors consuming RabbitMQ events
concurrently, and tuned the backpressure so it stopped crashing under load. Monitoring metrics updated from many threads
used AtomicIntegers, shared maps used ConcurrentHashMap, and the services composed their asynchronous work with
CompletableFuture. The Spring Boot services stored their data in MongoDB.
