---
date: 2026-12-28
title: You Should Never Have A Server With An Uptime Greater Than 7 Days
description: Constantly reprovisioning servers leads to dramatic software platform improvements in agility, security, and resilience.
tags:
  - Distributed Systems
  - Capacity Planning 
  - Platform Engineering
  - career
  - Kubernetes
weight: -210
mermaid: true
---

# Introduction

Leaving servers running for a long time without any maintenance leaves software infrastructure fragile in several ways. Updates get harder if they aren't exercised often, the server provisioning process can get stale, and application resilience to disruptions and emergencies becomes unknown. These issues grew more pertinent in 2026 as LLM agents became excellent at finding vulnerabilities in software. Evidence for this can be found in the explosion of CVE disclosures and hacks [over the last couple of years](https://www.petervijeh.com/projects/hacks-and-outages).

Maximum uptime is the simplified goal in the pursuit of constant server reprovisioning, but the true goal is about the server lifecycle. From the time a server is racked and plugged in, to when it is decommissioned, there are dozens of provisioning steps that transform an inert piece of metal into the workhorse behind a datacenter. The 7 day limit is only a suggested maximum lifetime of a server as it strikes a fair balance between platform agility and minimizing unnecessary churn in the platform. Based on organizational requirements, [this could be faster](https://blogs.vmware.com/tanzu/the-three-r-s-of-enterprise-security-rotate-repave-and-repair/), and [isn't a new idea](https://blog.diogomonica.com/2017/09/01/two-metrics-that-matter-for-host-security/). When first adopting this process the target speed could be much slower to allow the platform to build up the necessary resilience. The real figure is the one that minimizes server lifetime while remaining within an error budget. This is heavily influenced by the types of servers available, their quantity, the bandwidth capacity of the cluster, and the resilience of the platform.

Figure 1 shows a flow chart of what the server lifecycle looks like at a high level:

{{< mermaid >}}
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#f4f4f4", "primaryBorderColor": "#888888", "lineColor": "#555555"}}}%%
flowchart TD
    A[Rack and set up BMC] --> B[Validate firmware and hardware]
    B --> C[Install OS image]
    C --> D[Allocate to a cluster]
    D --> E[Configure and join cluster]
    E --> F[Serve workloads]
    F -->|Before it is 7 days old| G[Drain]
    G --> C
    G -->|Broken or retired| H[Repair or decommission]
    class C,D,E,F,G key
    classDef key fill:#fff3bf,stroke:#ffcd00
{{< /mermaid >}}

To achieve continuous server reprovisioning, platform software engineers need to leverage tools like immutable infrastructure and automated provisioning to make sure that server level changes are quick and easy; not only for being able to respond quickly to the firehose of CVEs that are being disclosed, but also to continuously evolve software infrastructure in a changing world. By making sure there are no long-lived servers in a platform, reprovisioning can act as a forcing function to follow modern best practices around server maintenance as well as application resilience.

## Definitions

I am a platform software engineer who develops software platforms in both bare metal and public cloud environments using Kubernetes. The platforms I have worked on prioritize timely patching and regular server replacement. The design below is made to be as generic as possible and based on publicly available tools. It is my goal that the underlying concepts I share are generalizable to any software infrastructure stack. That could be clusters hosted by a cloud provider, on-premises, or even non-Kubernetes orchestrators. As bare metal environments are more complicated, and my most recent experience is heavily weighted towards Kubernetes, this blog post will be focussed on bare metal environments and will be flavoured with much Kubernetes terminology. Here are some key terms to make reading this post easier:

**Server:** In Kubernetes parlance, the terms "[Node](https://kubernetes.io/docs/concepts/architecture/nodes/)" and "server" are often used interchangeably. I will also be using them to mean the same thing throughout this post.

**Immutable Infrastructure:** The practice of never touching a piece of software infrastructure after it has been deployed. The only way to make a change is to fully reprovision the resource from scratch. This forces clean builds, clean infrastructure, and pipecleans the provisioning process.

**Automated Provisioning:** A combination of tools and processes combined to make deployment of software infrastructure automated. This includes, but is not limited to, the provisioning of networks, servers, and clusters.

**Controller and Operator:** A controller is a process running in a loop comparing the desired state of a system versus its actual state. If the actual state differs from the desired state, it will work to reconcile the difference. In Kubernetes parlance, an operator is a controller that uses [Custom Resources](https://kubernetes.io/docs/concepts/extend-kubernetes/api-extension/custom-resources/) to manage a specific application. In this post, controller is the generic term for the pattern and an operator is used for application specific controllers in a Kubernetes cluster.

# Principles Behind Continuous Server Maintenance

The below software engineering principles, when combined, allow for constantly replacing servers in a software platform. The minimum criteria needed to consider continuous server maintenance are a software platform that can self-heal and applications that leverage the platform to be resilient. That symbiosis is tested by continuously exercising graceful and abrupt server level disruptions, measured against an allowance of end user impact. When things are going well, the platform continues to improve and evolve. When end users feel too much pain, the rate of change slows and stabilization is prioritized.

## Kubernetes Resilience And Self-Healing

> Kubernetes is designed with self-healing capabilities that help maintain the health and availability of workloads. It automatically replaces failed containers, reschedules workloads when nodes become unavailable, and ensures that the desired state of the system is maintained. - Kubernetes documentation, [Kubernetes Self-Healing](https://kubernetes.io/docs/concepts/architecture/self-healing/)

Kubernetes implements [eventual consistency](https://dl.acm.org/doi/10.1145/1435417.1435432) via the [controller pattern](https://github.com/cncf/tag-app-delivery/blob/163962c4b1cd70d085107fc579e3e04c2e14d59c/operator-wg/whitepaper/Operator-WhitePaper_v1-0.md). In a nutshell, this means that the users of a Kubernetes cluster define their desired state, and various controllers run in a loop checking the actual state versus the desired state. If there is a discrepancy, the controllers work to restore the status of the cluster to the desired one.

This is a powerful foundation to build on as applications in a Kubernetes platform can define the desired state of their applications, and the underlying infrastructure can change with little or no impact to the application itself. What this unlocks is the ability to make infrastructure changes regularly without fear of causing downtime and impacting the users of the application.

In a simple example, a stateless application [Pod](https://kubernetes.io/docs/concepts/workloads/pods/) can be part of a [Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) with multiple replicas, fronted by a [Service](https://kubernetes.io/docs/concepts/services-networking/service/) which provides an address through which to reach the backing Pods. Pods get rescheduled on to new Nodes when Nodes are drained of workloads for decommissioning. If one replica out of many is rescheduled, the Service's list of backing Pods is updated gracefully so as to not continue forwarding requests to the lost Pod. That lost Pod is added back as a new Pod part of the same Deployment. After the old Pod drains gracefully and the new Pod passes initial readiness probes, the new Pod can start serving requests and users wouldn't notice any difference. This is because there is a [series of controllers](https://book-v1.book.kubebuilder.io/basics/what_is_a_controller.html) that work together in concert to ensure that the intended state of the Deployment is always restored.

Continuing the simple example, in the event of a disaster, where _all_ Pods are lost, Kubernetes' self-healing properties still kick in. No matter what, the controllers responsible for the declared resources in the cluster will keep trying on an infinite loop to make sure that the desired state of the cluster is restored.

Understanding the inherent resiliency and self-healing in Kubernetes is what gives platform software engineers the confidence to make infrastructure level changes. Nodes may come and go. Even entire clusters can come and go so long as there is a backing store for its state. What matters is that there is a declared state and that there are processes following the controller pattern that always ensure the actual and intended states of the cluster are one and the same.

## Service Level Objectives And Error Budgets

> Extreme reliability comes at a cost: maximizing stability limits how fast new features can be developed and how quickly products can be delivered to users, and dramatically increases their cost, which in turn reduces the numbers of features a team can afford to offer. - Site Reliability Engineering, Chapter 3, [Embracing Risk](https://sre.google/sre-book/embracing-risk/).

It is possible to run software infrastructure without ever making changes to it, and that would lead to a temporarily stable platform for the applications running on it. Application developers could rest easy knowing that no regular operations couldn't impact them and their users. That is until disks need to be wiped, hardware starts to fail, certificates expire, and bugs begin to accumulate. Taking this approach leads to stagnant infrastructure that does not evolve and cannot respond to changing needs. The real world isn't static; neither should your infrastructure be.

Google's [Service Level Objective](https://sre.google/sre-book/service-level-objectives/) (SLO) concept is a useful tool to understand just how much disruption applications can tolerate in terms of time unavailable. With an SLO comes an error budget to ensure that the amount of time the platform was unavailable fits within the SLO. Even with well designed applications running on well designed platforms, change can lead to unintended consequences. However, using an SLO and an error budget gives platform software engineers the wiggle room they need to embrace that risk and continually improve their infrastructure.

Based on the needs of the users of the infrastructure platform, SLOs can be used to define what rules the platform imposes on applications, and establish what tools developers have to protect themselves from disruption. For instance, Kubernetes application developers may protect their applications with [PodDisruptionBudgets](https://kubernetes.io/docs/reference/kubernetes-api/policy/pod-disruption-budget-v1/) and termination grace periods so that they have the ability to react to a Node being decommissioned. On the other hand, assuming that it fits into the SLO contract of the platform and the uptime requirements of the application, the workload blocking a Node drain could be [forcibly deleted after a period of time](https://docs.cloud.google.com/kubernetes-engine/docs/best-practices/upgrading-clusters). This presents a Yin and Yang dynamic between the platform demanding the ability to make changes, and the workloads on the platform demanding stability. The correct answer for many of these situations is found by examining the SLO and error budget of the platform.

When you make changes, things can go wrong. The better the platform is designed, and the better applications are built to be resilient, the more infrastructure level changes are made possible. Well built Kubernetes clusters with well behaved workloads rarely run into disruptions that are felt by end users of applications. The platform is designed in such a way that doing server maintenance respects the applications enough that they get enough time to handle the incoming disruption gracefully, and applications respond to disruptions well enough to allow the platform to evolve without impacting any SLOs.

By continually replacing servers, the applications that depend on them are forced to accept that they are in a hostile environment and must be built to withstand regular disruption. The regular maintenance exercises application resilience, and when a real emergency happens, like a server failure, that situation is handled gracefully. As resilience improves, so too does the speed at which the platform can be changed.

## Chaos Engineering

> Chaos engineering is the discipline of experimenting on a system in order to build confidence in the system's capability to withstand turbulent conditions in production. - [Principles of chaos engineering](https://principlesofchaos.org/)

Building on SLOs and error budgets, chaos engineering adds in a random element to testing resiliency. The concept is simple: destroy random objects in a platform and observe how the platform responds and how applications handle disruptions. This is not the same as working out the ideal [happy path](https://cris.maastrichtuniversity.nl/en/publications/bpmn-a-meta-model-for-the-happy-path/) for doing graceful server maintenance. Instead, this is deliberate, random, and abrupt disruption that tests all of resiliency, self-healing, and SLOs.

In a Kubernetes context, breaking things at random triggers controllers to restore them back to their intended states. These things could range widely from deleting configurations, to slowing down applications, to hard rebooting Nodes themselves. Doing a hard shutdown of a Node is most relevant to the goal of building the resilience to facilitate constant Node churn. When a Node is randomly shut down or even removed, it's expected that all elements of the platform work together to restore the cluster back to its intended state. That means the previously scheduled workloads on that Node know how to handle both a graceful and abrupt disruption, and the platform handles rescheduling the workload or restoring the Node.

Chaos engineering also needs to strike a balance between testing resiliency and upholding an uptime SLO. The number of experiments needs to be sufficient to build confidence in the platform, but not so much that they cause real issues for end users. If the error budget has been exceeded due to chaos engineering disruptions, improve the platform and reduce the number of experiments until the budget has been replenished.

# How To Start Constant Server Reprovisioning

There are 2 sides of the software platform coin. There's the platform itself, and the applications that run on it.

## Platform

As mentioned previously, the goal is not to just reboot servers, but to fully reprovision them continuously. What this requires is a holistic view of all the components involved when a server is added to your infrastructure. This starts from the time that an order is placed for a server, to the time that it starts to serve applications. In between could be dozens of services and controllers involved in configuring the server and allocating it to serve the correct function in the platform. Fully reprovisioning a server should exercise as many components of the system as possible, within reason.

The below sections give high level descriptions of the components needed to automate the server lifecycle. Readers already running in bare metal environments should skip to [Putting It Together To Reprovision Servers](#putting-it-together-to-reprovision-servers).

The next sections gloss over other important aspects in terms of security, public internet networking, datacenter private links, VPNs, edge networking, and nearly the entirety of the application infrastructure that developers expect as part of the modern developer experience. They are for the core components necessary for managing the lifecycle of a server in a datacenter. There will be (at least) 2 future blog posts that describe in finer detail what controllers go into a software platform, for the core infrastructure side and the developer experience side.

Control loop diagrams are provided in sections below to show how a server is added to a datacenter and what the controllers do to transform the server into a Kubernetes Node.

### Source Control System

A source control system like git is the very first thing that needs to be set up when building a platform from scratch. All of the core infrastructure pieces that will be built up should have their configurations defined in an infrastructure code repository that engineers can access from their laptops. It is noted as the first part of the platform, because there initially is no server required to start a source control repository. However, very quickly after setting up the datacenter's network, a server should start hosting the source code.

### Datacenter Network 

Networking has to be set up in the datacenter for servers to make use of, including the initial source control server. While the first git server to just initialize datacenter networking might run on an engineer's laptop, as soon as is feasible, a server should be racked to act as a permanent source control server.

This blog post is not about how to design a network for a datacenter, but expect at least each rack to have 2 switches, racks to be connected by core routers, and the edge protected by firewalls. For the sake of this post, a detail worth noting is that there should be a separate subnet and VLAN for the management interfaces of the servers that are going to be added to the datacenter. These management interfaces are going to be key to managing the lifecycle of servers during continual reprovisioning.

### Foundational Services

Once the datacenter's network is up, and a git server is running in it, there are some foundational services that need to be added to start configuring everything else that will run in the datacenter:

- **Package Management And Image Registry:** Once a git server is up there should be configuration code and a process to start creating and storing OS images in an image registry. The image registry at first will store OS images, but later for the platform will be extended to also store container images. The term "git forge" is becoming popular to describe git servers that include many features like image storage, both [GitHub](https://github.com/enterprise) and [GitLab](https://about.gitlab.com/) can store OS images as well as container images. [Artifactory](https://jfrog.com/artifactory/) is a service that is focussed primarily on package and image storage if the separation of concerns is important.
- **Inventory Management And IP Address Management (IPAM):** This service needs to be configured in alignment with the datacenter network to track the capacity of the configured subnets and provide a service that new servers will request IP addresses from. This solution should be combined with Dynamic Host Configuration Protocol (DHCP) so that when new servers start via network booting, they can be assigned a valid address via DHCP and have that assignment recorded in the IPAM solution. Often the choice of IPAM is made based on the type of network hardware used, but more generic tools like [NetBox](https://netboxlabs.com/) and [Device42](https://www.device42.com/) are popular as well.
- **Preboot Execution Environment (PXE):** When a new server is added to the datacenter, it should have the capability to network boot and have a PXE server found via DHCP to start installing an OS. Some popular tools are [Tinkerbell](https://tinkerbell.org/), [Canonical MAAS](https://canonical.com/maas), [Foreman](https://docs.theforeman.org/), and [Cobbler](https://cobbler.readthedocs.io/en/latest/index.html).
- **Time:** Time synchronization is an important foundational component that makes sure things like TLS certificate validation works, especially for new servers that are getting brand new certificates for their management interfaces. The field is dominated by [Network Time Protocol](https://en.wikipedia.org/wiki/Network_Time_Protocol) servers. [chrony](https://chrony-project.org/) is an improved implementation of NTP.
- **Domain Name System (DNS):** When servers are added to a datacenter, they should be given hostnames to make them more human friendly to manage and to map their names to IP addresses, but also to provide basic metadata about them. The naming convention of servers can vary, but often they involve an incrementing numerical ID and some information about the location of the server.
- **Identity And Access (IAM):** The initial servers, network devices, and management interfaces will need to make use of authentication and authorization. This is both for the engineers doing the initial setup to be able to safely collaborate, but also so that later platform automation can use service accounts to interact with the components of the platform. Lightweight Directory Access Protocol (LDAP) implementations like [OpenLDAP](https://www.openldap.org/) or [Active Directory](https://en.wikipedia.org/wiki/Active_Directory) are popular choices for self-hosted IAM, but a lot of the industry is moving towards outsourcing IAM to hosted solutions like [Okta](https://www.okta.com/en-ca/) or [Entra ID](https://learn.microsoft.com/en-us/entra/identity/).
- **Secrets And Certificates:** Things like encryption keys, Secure Shell (SSH) keys, and Transport Layer Security (TLS) certificates are necessary to protect the traffic both within and on the edge of the datacenter network. Without this, the platform can be easily compromised and things like unencrypted credentials can be sniffed over the wire. Tools like [Vault](https://www.hashicorp.com/en/products/vault) and [OpenBao](https://openssf.org/projects/openbao/) are popular for both secret and certificate management, and Active Directory Certificate Services is a common private certificate authority as well.

Together these services form the core of the datacenter from which all other services are built; including platform controllers that are built to manage them. Many of these core services interlock in their functionality and need reconfiguring as other components come online to ensure that they are interoperable.

After the full server lifecycle platform is stood up, the servers running foundational services should also be imported into a management cluster and be subject to the continual server reprovisioning process.

### Server Procurement

There had to be an initial purchase of networking devices and servers to begin bootstrapping the datacenter platform, but this section is placed after initial setup to transition to running a software platform. After the foundational services have been set up, the initial configurations of servers can be predetermined to immediately join the network and start running OS images via network booting. What is needed, at a minimum, is a network interface and for the server to fetch an image via a PXE server.

At this point, a great deal of planning will be necessary. The model and specifications of servers are going to need to be compatible with the existing infrastructure, and also be appropriate for the expected future applications that will be running on them. It's also necessary to plan out the disk layout of the servers.

Some questions to ask about disk management are:

- Will users of the platform be given access to local disks on the servers?
- Should Redundant Arrays Of Independent Disks (RAID) be used? Should RAID be hardware or software?
- How will data lifecycle be handled? When a server is reprovisioned, is the data wiped or kept for reuse?
- What will the boot partition setup look like? How about volume groups and logical volume management?
- Should disks be subdivided into partitions for users? 

After all of this planning and server buying, once the server is plugged into power and the switch at the top of the rack, it will automatically PXE boot, to install an OS and get an IP address and hostname. The intended OS building process is described in a later section.

### Baseboard Management Controller (BMC) Setup

BMCs act as separate management interfaces for servers. They use a separate IP address from the server itself and allow for remote management of a server via web UI, Redfish Application Programming Interface (API) or Intelligent Platform Management Interface (IPMI). The major things to set up that rely on the foundational infrastructure are for the BMC to request an IP address and hostname, a TLS certificate, and set up its own authentication and authorization for engineers and platform automation alike to interact with it.

{{< mermaid >}}
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#f4f4f4", "primaryBorderColor": "#888888", "actorLineColor": "#cccccc", "noteBkgColor": "#fff3bf", "noteBorderColor": "#ffcd00"}, "sequence": {"width": 120, "height": 50, "actorMargin": 50, "diagramMarginX": 5, "mirrorActors": false, "wrap": true}}}%%
sequenceDiagram
    participant INV as Inventory and IPAM
    participant CTL as Platform Controllers
    participant BMC as BMC
    participant NET as DHCP, DNS, and NTP

    Note over BMC: Server is racked, cabled, and powered
    BMC->>NET: Request an IP address
    NET->>INV: Record the assigned IP address
    NET-->>BMC: IP address and hostname
    CTL->>BMC: Set up TLS certificate and access control
{{< /mermaid >}}

### Firmware And Hardware Validation

The first new platform service to implement after servers and BMCs are running is firmware and hardware validation. When a new server network boots, it can be instructed to run some checks. For example, the service can validate that the manufacturer configured it with the expected BIOS/UEFI settings and firmware versions, or it can run hardware burn-in tests to make sure the server meets its performance specifications. If either of these tests fail, they can trigger automatic remediation workflows. In the former case, configurations can be quickly corrected programmatically via the BMC, but with the latter a remote hands technician in the datacenter will need to be called upon to potentially replace parts.

{{< mermaid >}}
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#f4f4f4", "primaryBorderColor": "#888888", "actorLineColor": "#cccccc", "noteBkgColor": "#fff3bf", "noteBorderColor": "#ffcd00"}, "sequence": {"width": 108, "height": 50, "actorMargin": 8, "diagramMarginX": 5, "mirrorActors": false, "wrap": true}}}%%
sequenceDiagram
    participant INV as Inventory and IPAM
    participant CTL as Platform Controllers
    participant BMC as BMC
    participant SRV as Server
    participant NET as DHCP, DNS, and NTP
    participant PXE as PXE Server

    loop Until all checks pass
        CTL->>BMC: Request a network boot
        BMC->>SRV: Power on
        SRV->>NET: Request an IP address
        NET-->>SRV: IP address and PXE server location
        SRV->>PXE: Request a boot image
        PXE-->>SRV: Validation image
        SRV->>SRV: Check firmware and test hardware
        SRV-->>CTL: Validation results
        alt Wrong firmware or settings
            CTL->>BMC: Correct the settings
        else Hardware failure
            CTL->>INV: Set status to failed
            Note over SRV: Technician replaces parts
        end
    end
{{< /mermaid >}}

### Image Building Pipelines

Including both the infrastructure OS images and application container images, servers are going to need to run something to be useful. Following modern development practices, source code repositories for creating said images are accompanied with Continuous Integration (CI) pipelines that build, test, and store images. When a server network boots, the PXE server needs to know where to fetch an OS from, and that OS needs to be uploaded from somewhere. That somewhere is in this component. Additionally, once the server starts to serve applications, it should be fetching those applications as container images to run.

Building the Node OS is a tightly coupled process with the procurement of servers. This phase covers server configurations like authorization and authentication, package management, container runtime daemon installation, and kernel tuning. Often OS image building pipelines make use of [Packer](https://www.hashicorp.com/en/products/packer), [bootc](https://bootc.dev/), [NixOS](https://github.com/nix-community/nixpkgs), or the [Talos Image Factory](https://factory.talos.dev/). None of these tools completely dominate the landscape of node OS image building, and each provides different pros and cons.

For application image building, however, [Docker](https://docs.docker.com/build/) is the overwhelmingly dominant tool for building containers. Application code repositories are almost universally accompanied by Dockerfiles to build them, and the resulting built images are stored in image registries for Nodes to pull from. Not all containers are built in-house, however. Many organizations run unmodified Kubernetes images for their clusters, and for those cases the image registry should be configured to mirror the upstream source of the Kubernetes source images. Mirroring improves the security of the platform by not having servers pull directly from the big bad internet, and also saves a lot of network traffic at the edge of the network.

Both types of images are necessary for the servers in the datacenter to be useful. Once they are in place, they can be used to start running Kubernetes clusters.

{{< mermaid >}}
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#f4f4f4", "primaryBorderColor": "#888888", "actorLineColor": "#cccccc", "noteBkgColor": "#fff3bf", "noteBorderColor": "#ffcd00"}, "sequence": {"width": 108, "height": 50, "actorMargin": 8, "diagramMarginX": 5, "mirrorActors": false, "wrap": true}}}%%
sequenceDiagram
    participant INV as Inventory and IPAM
    participant CTL as Platform Controllers
    participant BMC as BMC
    participant SRV as Server
    participant NET as DHCP, DNS, and NTP
    participant PXE as PXE Server
    participant REG as Image Registry

    CTL->>INV: Set status to imaging
    CTL->>BMC: Request a network boot
    BMC->>SRV: Restart
    SRV->>NET: Request an IP address
    NET-->>SRV: IP address and PXE server location
    SRV->>PXE: Request an OS
    PXE->>REG: Fetch the OS image
    REG-->>PXE: OS image
    PXE-->>SRV: Install the OS to disk
    SRV->>SRV: Boot from disk
    SRV->>NET: Synchronize time
    SRV-->>CTL: Imaging complete
    CTL->>INV: Set status to unallocated
{{< /mermaid >}}

### Server Allocation

Up until this point, servers have been set up, but they have not been joined to any cluster to run any workloads. After a server has been imaged, it should be allocated to a cluster to perform a certain function. The foundational inventory management tool is critical to getting this right. Each server should be provided a piece of metadata to indicate what its role, cluster, and current status is. For instance, states could be imaging, unallocated, allocated, or failed, among others. Allocation metadata can be extended to include the role and cluster of the Node.

A popular abstraction layer here is [Cluster API](https://cluster-api.sigs.k8s.io/) combined with an infrastructure provider such as [Metal3](https://metal3.io/) or Tinkerbell to define cluster creation. Cluster control planes can be defined that require a certain number of Kubernetes control plane Nodes and state tracking Nodes that usually run [etcd](https://etcd.io/). The allocator can look at the desired state of Kubernetes clusters and start assigning unallocated Nodes to those clusters. The allocator would have to share management of the server's status metadata to track its progress with other infrastructure level components. A platform controller could mark a Node as imaging while it is PXE booting, and mark it as ready and unallocated when imaging is complete. If the Node existed previously, it may have data disks that correspond to PersistentVolumes in a cluster, that would be handled by an additional piece of metadata that assigns a Node to a specific cluster. If a cluster is missing a Node, the allocator should prefer an unallocated Node that had been assigned in the past to that cluster to preserve any potential local disk usage.

The core loop in the server allocation layer of the platform is to see how many Nodes are needed of specific types and in specific clusters. There could be requirements that the Nodes need to have certain server specifications, for instance in a heavy data processing cluster the servers with the best disks and most memory could be selected, or in an LLM training cluster the servers with the best GPUs. The reconciliation loop checks how many Nodes are needed where, and then goes into the pool of unallocated servers and looks for matching servers to fulfil those requirements.

{{< mermaid >}}
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#f4f4f4", "primaryBorderColor": "#888888", "actorLineColor": "#cccccc", "noteBkgColor": "#fff3bf", "noteBorderColor": "#ffcd00"}, "sequence": {"width": 120, "height": 50, "actorMargin": 120, "diagramMarginX": 5, "mirrorActors": false, "wrap": true}}}%%
sequenceDiagram
    participant INV as Inventory and IPAM
    participant CTL as Platform Controllers
    participant K8S as Kubernetes API

    loop Continuously, so that actual Nodes match desired Nodes
        CTL->>K8S: Get desired and actual Node counts
        K8S-->>CTL: Node counts
        opt Fewer actual Nodes than desired
            CTL->>INV: Find a matching unallocated server
            INV-->>CTL: Server details
            CTL->>INV: Set status to allocated, with cluster and role
            Note over CTL,K8S: Function Specific Configurations are how the server joins the cluster, raising the actual Node count
        end
    end
{{< /mermaid >}}

### Function Specific Configurations

Once allocated, the Kubernetes platform specific software needs to be added to Nodes. In the described server provisioning pipeline in this blog post, servers are all given the same image with the same standard configurations, but different software and tuning requirements exist for the different roles that a Node can assume.

The astute reader will notice that this is not pure immutable infrastructure. This is another tradeoff decision to make when designing the platform. At what point of the provisioning pipeline is a server given its role? If the decision was made earlier in the pipeline, then pure immutability could be achieved by having different images to boot off of. In the server lifecycle platform described in this post, though, that decision is not made until there are servers in an unallocated pool, and a cluster asks for a new server. So in this example, role specific software is added as a second phase after imaging.

The software added to Nodes are things like kubelet, a kube-apiserver (and accompanying controllers), an etcd datastore, a Container Network Interface (CNI), and workload specific tuning for the workloads that are expected to run on the Node. The difference between the Node configuration here and in the Node OS building pipeline, is that configurations become more specific to the role of the Node. An allocated Node begins to accumulate facts about itself in the form of metadata describing its function and the cluster it belongs to.

There will need to be an additional controller, or multiple controllers, that know how to set up Nodes based on their role. For instance, etcd Nodes will need initial bootstrapping configurations to start their cluster, and subsequent etcd Nodes will need to know how to join a running etcd cluster. Likewise, Kubernetes control plane nodes running the kube-apiserver will need to know where the backing etcd store is located. All Nodes must run a kubelet daemon, and that kubelet daemon will need configuration to find the API server's IP address and trust the API server's certificate.

Kernel configurations deserve a special note as the order that they are tweaked in the server's lifetime matters. Some kernel configurations must be in place before a server boots up and should be in place during the initial OS imaging process. Another edge case is with kernel parameters that are read during process start time. They must be in place before the processes that require them start, otherwise they don't apply. The last, and easiest case, are kernel parameters that are set at runtime and can affect running processes.

For kernel tuning, kexec can shorten the reboot time in any phase of the Node's lifecycle, but these types of configurations should ideally be in place earlier in the boot image. kexec skips firmware initialization and potentially exposes a server to some vulnerabilities, so it should be used carefully.

Beyond OS level configurations, though, the Node should pull in as many things as possible via containers and run them as Pods in a Kubernetes cluster. Standard log forwarding, monitoring daemons, and security daemons that are pulled in once the Node is up and running allow for these parts of the platform to be modified by doing Kubernetes rollouts instead of reprovisioning servers.

{{< mermaid >}}
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#f4f4f4", "primaryBorderColor": "#888888", "actorLineColor": "#cccccc", "noteBkgColor": "#fff3bf", "noteBorderColor": "#ffcd00"}, "sequence": {"width": 120, "height": 50, "actorMargin": 50, "diagramMarginX": 5, "mirrorActors": false, "wrap": true}}}%%
sequenceDiagram
    participant CTL as Platform Controllers
    participant SRV as Server
    participant REG as Image Registry
    participant K8S as Kubernetes API

    CTL->>SRV: Install worker software and cluster credentials
    SRV->>K8S: Join the cluster as a worker Node
    K8S-->>SRV: Assign networking and monitoring Pods
    SRV->>REG: Pull container images
    REG-->>SRV: Container images
    SRV->>K8S: Report Node as ready
{{< /mermaid >}}

### Start Serving The Platform

By this point, most everything is in place to start deploying Kubernetes manifests to the clusters and running real workloads! The servers have been racked, imaged, allocated, configured, and initialized into real Kubernetes clusters. As the datacenter network and IP ranges have been preconfigured, the CNI of the Nodes provides interconnectivity between Pods and Nodes running automatically, and the kubelets of the Nodes are ready to receive instructions from the API servers for what types of applications need to be run. Depending on the CNI used, load balancing may be implemented without needing a special Node role or other load balancing appliance as well.

One important caveat to note is that the Node needs to pass some readiness checks at the platform level, not just the Kubernetes level. A Node in Kubernetes has a very simple readiness status that the kubelet is able to report to the API server. However, this up check does not fully cover the new Node being compatible with the platform, or that any of the additional software installed on it is working correctly. By adding a second layer of readiness checks at the platform level, this acts as a safeguard to make sure that a bad OS rollout does not go too far without being caught.

This is not the end of the software platform story on Kubernetes, but it is the last step in having a running platform. After this point, the next priority is to build for the application developer's experience to make deployment easy, with things like network block storage, S3 API compatible object storage, CI and Continuous Delivery (CI/CD) infrastructure, standard logging, monitoring, auditing, cataloguing, Role Based Access Control integrations, and dozens of other platform components.

### Putting It Together To Reprovision Servers

With all of the above components described, the parts are in place to implement controllers that can take servers out of service. This is not only for continual reprovisioning, but also for incident response, hardware failure response, re-allocation, or just any regular administrative task a platform engineer may wish to do. There are 2 layers of abstraction, one is the Node from its own perspective as a member of a Kubernetes cluster, and one is the Node from the platform's perspective as a server in a datacenter. A server cannot be simply taken out and reallocated to a cluster, it needs to first be drained of workloads from its perspective, and the platform must know when the Node is ready to be deleted from the workload cluster and reprovisioned.

When selecting Nodes to remove for reprovisioning, there are several considerations to factor in. The easiest thing to do is to select the oldest Nodes and cycle through the cluster that way. However, there need to be speed limits set to make sure that interruptions don't end up becoming breaking disruptions. For instance control plane Nodes could be in a separate Node pool and only cycled one at a time, giving their dedicated configuration controllers control of making sure that the control plane is always healthy. Worker Nodes are necessarily slowed by PodDisruptionBudgets and drain times, but also worker Node pools should have configured maximum unavailable capacity limits to make sure not too much capacity is lost at once. Any failing Nodes count towards that lost capacity. The unavailable capacity limit should be a number chosen based on the goal maximum Node age and the safest number of Nodes to lose given the applications running in the cluster.

After selecting Nodes to remove, the reprovisioning process has decisions to make on where to send the server back into the provisioning pipeline, and what to do with the disks on it. For instance, a server which might be taken out for a longer period of time for a part replacement or full decommissioning might have its disks entirely wiped and be removed from the server pool. The same disk wiping process could be triggered if the server was allocated from one cluster to another. If the server is just being reprovisioned in place, though, then retaining a disk's data could save a lot of time for a stateful application when it is rescheduled and needs to re-replicate data to catch up with the other running application Pods.

It is a choice on whether to send the server all the way back to the BMC setup and hardware validation phases, but that is a tradeoff as it would increase the amount of time it takes to reprovision the server. A balance must be struck. Under normal circumstances, the server is still performing as expected, and firmware updates come a lot less often than regular software updates, so going so far back in the pipeline is not as critical. Instead, a sensible place to send the server back to would be the imaging phase.

To send the server back to the imaging phase, a controller would change the status of the server in the inventory management component back to an imaging status, and instruct the server via BMC to do a network boot again. The network boot server would then reinstall the Node's operating system, and it could go through the server lifecycle to rejoin its cluster or potentially be allocated to a new cluster. This part of the lifecycle is where new OS images are introduced. At any point, a new image could be built and uploaded to the PXE server, and Nodes can be configured to use the new image. In a constantly churning cluster, this requires careful tracking of rollout progress, and handling of rolling back bad images or handling concurrent version rolls stacking on top of each other before the first roll finishes.

The server can keep its hostname and IP address to make local disks reusable and have a consistent log record of it, but the boot partition should be wiped and recreated with a new OS installed on it. All the subsequent software on it as well would be installed fresh from that point. This is a less time consuming part of the server's lifecycle, and checks off all of the boxes to get the benefits from continuous server reprovisioning. The gap that is not tested is for brand new servers being added to the datacenter and hardware validation. Depending on datacenter scale, these are components that are regularly exercised anyway, and if not they can be triggered on a periodic basis for testing in a similar way to how disaster recovery drills are done.

Before marking the server as fully ready to be a Kubernetes Node, it should pass some readiness checks to make sure it works correctly. A regular Kubernetes Node reports as ready as soon as the kubelet is able to communicate with the API server, but this doesn't have awareness of how the Node fits into the entire platform, only the Kubernetes cluster. An additional layer of checks should be done to make sure that the Node is compatible with the cluster, which acts as a safeguard in the continuous reprovisioning pipeline to make sure a bad OS rollout doesn't spread through the whole cluster. If a Node fails these checks, it can count towards the unavailable capacity limit and either halt the rollout or trigger a rollback. To prevent Pods being scheduled on a bad Node, these initial checks can be done before the kubelet starts, or the Node could be tainted to prevent Pods from starting on it.

{{< mermaid >}}
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#f4f4f4", "primaryBorderColor": "#888888", "actorLineColor": "#cccccc", "noteBkgColor": "#fff3bf", "noteBorderColor": "#ffcd00"}, "sequence": {"width": 108, "height": 50, "actorMargin": 22, "diagramMarginX": 5, "mirrorActors": false, "wrap": true}}}%%
sequenceDiagram
    participant INV as Inventory and IPAM
    participant CTL as Platform Controllers
    participant BMC as BMC
    participant SRV as Server
    participant K8S as Kubernetes API

    loop Continuously, so that no Node exceeds the maximum age
        CTL->>K8S: Get Node ages and unavailable capacity
        K8S-->>CTL: Node ages and unavailable capacity
        opt A Node is due and the unavailable capacity limit allows it
            CTL->>K8S: Drain the oldest Node
            Note over CTL,K8S: Evictions respect PodDisruptionBudgets
            K8S-->>CTL: Node is drained
            CTL->>K8S: Delete the Node
            CTL->>INV: Set status to imaging
            CTL->>BMC: Request a network boot
            BMC->>SRV: Restart
            SRV->>SRV: Wipe boot partition, not data disks, and reinstall OS
            SRV-->>CTL: Imaging complete
            CTL->>INV: Set status to unallocated
            Note over INV,K8S: The server is unallocated but still assigned to its cluster, so it is added back to the same cluster
            CTL->>INV: Set status to allocated
            CTL->>SRV: Install worker software and cluster credentials
            SRV->>K8S: Rejoin the same cluster
            SRV->>K8S: Report Node as ready
            CTL->>SRV: Run platform readiness checks
            SRV-->>CTL: Check results
            alt Checks pass
                CTL->>K8S: Allow workloads on the Node
            else Checks fail
                CTL->>INV: Set status to failed
                Note over INV,K8S: Failed Nodes count towards the unavailable capacity limit, so a bad OS image stops spreading once the limit is reached
            end
        end
    end
{{< /mermaid >}}

## Application

Once the platform has the required functionality to implement constant server reprovisioning, applications on the platform need to ensure that they are resilient enough to survive losing servers from underneath them. Otherwise, doing server maintenance would impact end users.

The ideal application is a stateless one, where many replicas can be run across different servers. So long as the application has a way to signal to the platform how many replicas may be lost at once, this opens the window for the platform to choose which servers to reprovision. Many applications track state, however, and for those, they need to be able to receive signals from the platform that a server is going to be drained of workloads and they need to respond by shifting workloads to other servers.

### High Availability

> High availability (HA) is the ability of a system to operate continuously for a designated period of time even if components within the system fail. - [Ben Lutkevich, Robert Sheldon, Alexander Gillis](https://www.techtarget.com/news/What-is-high-availability-HA-Definition-and-guide/858737/)

An application should be highly available so that controlled disruptions do not have any impact. A replica of an application can continue to service requests while another replica is being replaced. With configurations like [affinity and anti-affinity](https://kubernetes.io/docs/concepts/scheduling-eviction/assign-pod-node/#affinity-and-anti-affinity) it is possible to ensure that replicas of an application are spread across several Nodes. This allows for Nodes to be replaced and workloads to be rescheduled during their maintenances.

But, the application deployment still needs to have a way to prevent _all_ replicas from being disrupted at the same time. A platform may wish to reprovision batches of servers at once, and the application needs a signal to the platform to define how many replicas may be lost at once. The exact number of allowed disruptions can be fine tuned to fit within the performance requirements of the application's end users. The Kubernetes way of doing this is the [PodDisruptionBudget](https://kubernetes.io/docs/reference/kubernetes-api/policy/pod-disruption-budget-v1/) which will allow a Pod to refuse to be drained from a Node if there are not enough replicas available to continue serving end users.

With a combination of Deployments, anti-affinity rules, and PodDisruptionBudgets, stateless applications on Kubernetes can achieve HA and survive the disruptions that the platform throws at them.

### Stateful Workload Drain Management

Stateful applications are more complicated than stateless ones. With a stateless application, there is no state to track and no data to persist. However, with a stateful application, a disruption can lead to irrecoverable data loss if it has not been gracefully handled. When catching a signal that a Node running a workload is being drained, that workload needs to trigger a procedure to gracefully shut down and either release the disk gracefully, such as with a leader/follower failover, or expect to migrate to another Node and delete the PersistentVolumeClaim it was using.

Until wider adoption and graduation of the [EvictionRequest API](https://github.com/kubernetes/enhancements/issues/4563) out of alpha status, the way to solve this problem is by combining PodDisruptionBudgets with application operators to intercept evictions. The PodDisruptionBudget would make a Pod eviction impossible, but the operator, through various mechanisms, could detect that the Node running the Pod was being drained. When a drain is detected, the operator can trigger the same workflows to gracefully terminate the application Pod, but finish by finally deleting the Pod to simulate a successful eviction. This approach requires application specific operators and drain detection logic.

The EvictionRequest API looks like a promising Kubernetes native way of solving this same pattern. When an application receives an eviction, it can use that to start gracefully shutting down and to communicate back to the Kubernetes API servers the progress of the eviction. This can allow time for the application to trigger things like leader/follower failovers, or allowing long-lived connections to finish, or persisting data to a data store before shutting down.

### Node Drain Policy

The Kubernetes way of protecting applications from disruptions via PodDisruptionBudgets grants a lot of power to application developers to prevent evictions when Nodes are drained. If the application developers wished to be truly safe, they could even use PodDisruptionBudgets that prevent any disruption at all!

This obviously goes counter to the platform's needs to maintain servers, so it is common for a platform to define a drain policy with rules around how long an application can block a drain. For example, in GKE clusters, a Pod blocking a drain for over 1 hour on a Node marked for replacement is [forcefully deleted](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/node-pool-upgrade-strategies).

This type of policy acts as a two-way negotiation between the platform and application. The platform has incentive to make server maintenance easier, and the application has the (more important) incentive to not cause impact to end users. The policy must be written in a way that comfortably gives any application time to respond to a disruption, but also leaves enough room for regular server maintenance.

This flow chart describes the platform's decision making process on whether to respect a Pod's PodDisruptionBudget or not:

{{< mermaid >}}
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#f4f4f4", "primaryBorderColor": "#888888", "lineColor": "#555555"}}}%%
flowchart TD
    A[Platform drains a Node] --> B{Does the PodDisruptionBudget allow it?}
    B -->|Yes| C[Evict the Pod]
    B -->|No| D[Wait while the application fails over]
    D --> E{Drain time limit reached?}
    E -->|No| B
    E -->|Yes| F[Force delete the Pod]
    C --> G[Pod starts on another Node]
    F --> G
{{< /mermaid >}}

# Common Objections And Roadblocks

There are several objections that come up when discussing continuous server reprovisioning. Most objections boil down to weighing resource constraints in either hardware or engineering power against the idealized vision of continuous server reprovisioning. There are legitimate cases where resources are simply insufficient to fully realize this process. However, it's not necessary to have a 1,000-engineer strong platform team with infinite hardware to implement the vision. Like any other software projects, continuous server reprovisioning can be tackled one component at a time, and each individual component delivers value without requiring the full stack to work cohesively from the start.

## YAGNI. Just Patch In Place

**Objection:** Why bother with all of this complexity? Instead simply patch servers in place instead of removing them from service and putting them back in.

**Reply:** Patching in place would achieve the goal of making sure no server has a long uptime, but it fails to recognize the value of exercising the server provisioning pipeline as well as the value of immutable infrastructure. Patching and rebooting servers uses a separate workflow outside of the regular server lifecycle, and doesn't validate the controllers used throughout. When new batches of servers are ingested, or hardware is legitimately taken out of service for repairs, most of the components involved in the hardware lifecycle process are not as exercised as the few involved in the out-of-band patching process.

That patching process loses sight of the benefits of immutable infrastructure. Patching instead of replacing makes configuration drift more likely, and weakens the security posture of the platform by not fully removing Nodes that may or may not have been compromised. To maximize security, reflashing firmware on every reprovision and wiping disks would solve many compromises that persist on a server after reimaging, but that would necessarily slow down the reprovisioning pipeline.

That being said, critical security responses can break glass and immediately patch servers in response to urgent security incidents. Ad-hoc patching inevitably leads to configuration drifts, and after doing so, new servers being imaged should come up with OS images that are already hardened against the vulnerability. Sometimes the patch is just a mitigation, not a root cause fix. That root cause fix could be addressed in the base OS image. It would not be recommended to be so immutable as to not be able to patch a server at all, unless the deployment process is as fast as the patching process, which is unlikely when real workloads are running on the platform. The platform should still continuously reprovision servers, but also keep the necessary flexibility to patch when necessary.

## Stateful Workloads Are Just Too Complicated

**Objection:** Stateful workloads like databases, ETL pipelines, or LLM training runs are too high-touch and sensitive to survive in such a hostile environment.

**Reply:** Distributed system environments force stateful workloads to have in-built resilience against unplanned disruption, and all this process adds are planned disruptions. For databases, the principles in this post around having operators to manage disruptions on behalf of the applications hold, and the operators can execute standard distributed system engineering practices like failovers. ETL pipelines and LLM training runs can have the impact of interruptions reduced by checkpointing regularly to restore from previous states. If the batch job really cannot tolerate a single Node failure, then an option is to tear down the entire cluster at the end of a run and reprovision it for the next run.

## This Is Impractical For Environments With Bare Metal Servers

**Objection:** In a public cloud environment like AWS, GCP, or Azure, it's easy to continuously cycle servers because they are mostly virtual machines (VMs) running on the cloud provider's hardware. There isn't much time cost to rebooting them, and they make use of network block storage which solves the problem of managing disks on servers for applications. There are even tools like [Karpenter](https://karpenter.sh/) that explicitly do the reprovisioning that this post is describing.

**Reply:** The argument is only partially correct. Bare metal environments require much more work than virtualized ones when reprovisioning nodes. VM reboot times are usually just a minute or so, whereas some physical servers can take up to 30 minutes and capacity planning is more difficult in a datacenter environment. However, harder does not mean impractical. With the right application configurations, the right controllers, and sufficient hardware capacity, it is possible to continually reprovision servers even in bare metal environments.

Capacity planning is a cornerstone of running a platform, as there should be enough slack in the system to allow for some servers to be cycled out for maintenance, while the remaining servers continue to run the platform and its applications.

Let's assume rebooting a server takes 30 minutes, and the provisioning pipeline takes another 30 minutes to re-ingest the server. These times are conservative estimates. In the real world, both of these figures would be dramatically faster. Presuming a 1,000 Node cluster running at 90% capacity and a node lifetime goal of 7 days, the ideal rate of churn in the cluster would be roughly 6 servers per hour. This represents only 0.6% of the cluster's capacity being taken out for maintenance at a given time. Assuming no blocking issues, this roll speed would ensure that no Node has a longer lifetime than 7 days.

The calculations in the above napkin math don't factor in any time to drain Nodes. Workloads need time to gracefully terminate, clustered ones need to re-replicate when they come back up, and those using local disks will need time on startup to re-read their data. With these considerations, even if we double the reprovisioning time, it would still only require 1.2% of the cluster capacity to be out of service for maintenance simultaneously.

See the table below for a comparison on different maximum Node ages and many are replaced per hour with either a 1 or 2 hour reprovisioning time estimate.

| Max Node age | Nodes replaced per hour | Nodes out at once (1 hour each) | Nodes out at once (2 hours each) |
|---|---|---|---|
| 30 days | 1.4 | 1.4 (0.1%) | 2.8 (0.3%) |
| 14 days | 3.0 | 3.0 (0.3%) | 6.0 (0.6%) |
| 7 days | 6.0 | 6.0 (0.6%) | 11.9 (1.2%) |
| 1 day | 41.7 | 41.7 (4.2%) | 83.3 (8.3%) |

This demonstrates that even a cluster at 90% capacity can comfortably spare the capacity to constantly reprovision servers. For a fun comparison, United States F-35 jets in the fiscal year 2025 were in a mission capable state only [44%](https://www.gao.gov/products/gao-26-108113), meaning that more than half the time a jet would be unable to perform its tasked missions. Continual node reprovisioning asks for much less spare capacity for maintenance than that.

Where losing a single Node constitutes a large portion of capacity, like in small clusters or with small Node pools with particular hardware, more thought can be spared on what constant Node reprovisioning looks like. A simple strategy would be to roll out an update at a defined interval, which minimizes the time window that interruptions happen at. For instance, in a cluster of 10 Nodes, the continuous reprovisioning process could happen once a week for a day. That would still achieve the goals behind continuous reprovisioning without subjecting the cluster to unnecessary churn.

## What About Bootstrapping?

**Objection:** The concepts in this post apply nicely to clusters that are running application workloads, but what about the platform itself? It comprises many platform services and those services have to run somehow.

**Reply:** This identifies a circular dependency, and is correct. It is presupposed that when servers are ingested into a datacenter that there are dependencies set up like networking, PXE boot servers, image registries, IPAM, IAM, and many other services.

When starting from nothing, platform engineers are forced to bootstrap these foundational services before any sort of automated ingestion of servers is possible. Each of the aforementioned services need to be configured by hand (using configuration management tools at least!) and afterwards the bootstrapping infrastructure needs to hand over management to a steady state infrastructure.

What this can look like is a datacenter environment where network devices are initially configured by hand, and a bootstrap cluster set up inside of the new network. Once the core infrastructure services are running, then the bootstrap cluster can either hand over control to a new permanent one, or it can start to manage itself.

The sharp edges when following this bootstrapping pattern are revealed when reprovisioning the control plane Nodes, observing platform service failures, or when catastrophic failures take the entire platform down. It is important to reprovision control plane Nodes in a controlled manner, realizing that control plane components do not get the same PodDisruptionBudget protections and that components like etcd are clustered and stateful services. In failure situations, the failing platform services need to be restored by platform engineers maintaining the cluster, and full cluster failures can only be recovered from off-site backups. Those backups would be used to re-bootstrap from scratch.

Under normal operations, though, once the bootstrap cluster has either handed off initialization or begun to self-manage, the platform would be able to continuously cycle its own Nodes. Of course, the same protections for applications in the form of PodDisruptionBudgets or EvictionRequest handling would apply to ensure that this procedure was safe. Even platform infrastructure could follow the same process, not just the servers that run application workloads.

## What's To Prevent A Bad Image From Infecting The Whole Fleet?

**Objection:** If continually replacing servers in the platform with new OS images, a bad image rollout would continue to deploy and eventually wipe out entire clusters.

**Reply:** The rollout of Nodes needs to be treated just as a rollout of an application Deployment is. Just as CD solutions like [Argo Rollouts](https://argoproj.github.io/rollouts/) provide functionality to slowly roll out Pods, check they are working correctly, and halt the rollout or trigger a rollback, so too must the platform treat rolling out Nodes.

The platform controllers need to have more sophisticated readiness checking on Nodes beyond the simple Kubernetes Node readiness status. The platform level checks ensure that the Node is compatible with the platform as a whole, not just that the kubelet is able to reach the API server.

When a bad deployment is detected, there are several choices on what to do. For instance, the Node can simply retry reprovisioning, as perhaps the error was transient. If the error is persistent, then the platform will continue to try to reprovision as many Nodes as possible until the preconfigured maximum unavailable limit, at which point the maximum fleet impact is felt. That is a good reason to keep the maximum unavailable capacity limit small, to limit the potential impact of a bad rollout. If the deployment were to get stuck at this point, then the platform can simply roll back to the last-known good image. An engineer can backstop the system and intervene to identify the root cause of the bad image and build a new one that corrects it.

# Conclusion

Platform engineering teams should make it a goal to continuously reprovision the servers running their platforms. As a platform develops this capability, the improvements in agility, security, and resilience begin to pay back dividends to the organization. Situations that were previously emergencies become humdrum, and engineers are freed up to focus on delivering the features that end users need. 
