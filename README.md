# SafarGo — Real-time Ride Booking with DevSecOps

![Architecture](docs/architecture.png)

A ride booking demo: book a Bike, Auto or Cab, track the driver live on a map, and start the ride with an OTP. No API keys, database or paid service is needed to run it.

> Learning project. No real rides or payments, and no user authentication.

## Features
- Rider and driver modes with real-time updates (Socket.IO)
- Fare estimate for three vehicle types
- OTP-verified ride start
- Demo driver takes over if no one accepts within 8 seconds
- OpenStreetMap + Leaflet map

## Tech stack
React, Vite, Node.js, Express, Socket.IO, Docker, GitHub Actions, CodeQL, Trivy, Dependabot, Kubernetes, Terraform

## Run locally
Needs Node.js 22.12 or newer.

```bash
npm ci
npm run dev
```
Open http://localhost:5173. To try both sides, open a second tab and join as a driver.

Production mode: `npm run build && npm start`, then open http://localhost:3000.

With Docker: `docker build -t safargo . && docker run -p 3000:3000 safargo`

Tests: `npm test`

## Security
- Security headers (Helmet), rate limiting and input validation
- OTP visible only to the rider, with limited attempts
- Non-root container, read-only filesystem on Kubernetes
- CI: npm audit, CodeQL, Trivy file and image scans, SHA-pinned actions

## Deploy
### Render (free tier)
New → Blueprint → select this repository. The free instance sleeps when idle, so the first visit is slow.

### Kubernetes on AWS EKS (optional, costs money)
EKS, the NAT gateway, nodes and the load balancer are billed by the hour. Destroy them after the demo.

```bash
cd terraform && terraform init && terraform apply
# run the command shown in the configure_kubectl output, then from the repo root:
kubectl apply -f k8s/app.yaml
kubectl get svc safargo

# clean up, in this order
kubectl delete -f k8s/app.yaml
cd terraform && terraform destroy
```
Before applying, replace `YOUR_GITHUB_USERNAME` (lowercase) in `k8s/app.yaml` and make the GHCR package public.

## Limitations
Data is held in memory, so it resets on restart and only one server instance is supported. Distances are estimates, not road routes.

## Credits
Map data and tiles © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), subject to their tile usage policy. Libraries keep their own licenses. Not affiliated with any ride-hailing company.

## License
MIT
