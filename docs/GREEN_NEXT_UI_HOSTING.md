# GREEN next-ui hosting (WO-343)

Template: [`infra/green-next-ui.yaml`](../infra/green-next-ui.yaml). It creates one
new stack of new resources only. It does not touch the Flutter distribution
(`EE0PAJB58A75G`, stack `streamwatch-frontend-dev`), the StreamWatch API, the
database, the VPC, the subnets, the NAT gateway or the `tmzai-cluster` cluster.

```
browser --HTTPS--> CloudFront (+ WAF) --VPC origin--> internal ALB :80 --> Fargate task :3000
                                                                            |
                                         HTTPS via existing NAT  <----------+--> StreamWatch API
```

The API stays the only authority for sign-in and admin checks. The app holds no
credentials: the user's JWT lives in the `sw_session` httpOnly cookie and goes
to the API on every call.

## Resources

| Logical ID | Type | Notes |
|---|---|---|
| Repository | ECR repository `streamwatch-next-ui` | Immutable tags, scan on push, keeps 20 images, **Retain** |
| LogGroup | `/ecs/streamwatch-next-ui` | 30 days, **Retain** |
| ExecutionRole + ExecutionPolicy | IAM | Image pull from this repository and log writes to this log group only. No task role. |
| AlbSecurityGroup | SG | In: 80 from the CloudFront origin-facing prefix list. Out: 3000 to the task SG only. |
| TaskSecurityGroup + TaskIngressFromAlb | SG | In: 3000 from the ALB SG only. Out: 443 (API Gateway, ECR, Logs via NAT). |
| LoadBalancer, Listener, TargetGroup | Internal ALB | Private subnets, HTTP 80, `ip` targets on 3000, health `/api/health` |
| TaskDefinition *(phase 2)* | ECS | 0.5 vCPU / 1 GB, X86_64, user `node`, container health check |
| Service *(phase 2)* | ECS `streamwatch-next-ui` | Fargate, no public IP, circuit breaker + rollback, 100/200 % |
| WebAcl | WAFv2 (CLOUDFRONT) | `POST /api/session` limited per IP per 5 min (block); IP reputation, known bad inputs and common rule groups (count or block) |
| VpcOrigin | CloudFront VPC origin | The internal ALB, http-only (traffic stays on the AWS network) |
| ResponseHeadersPolicy | CloudFront | HSTS, 1 year |
| Distribution | CloudFront | Default `*.cloudfront.net` certificate, HTTP redirected to HTTPS, caching off by default, `/_next/static/*` cached |

**Caching.** The default behavior uses Managed-CachingDisabled and
Managed-AllViewerExceptHostHeader. All cookies, query strings and headers
except Host are forwarded, and nothing is cached. Only content-hashed
`/_next/static/*` files are cached, and that behavior forwards no cookies.

## Parameters

There are no defaults for environment-specific values, so the operator must
supply each one.

| Parameter | Production value (verified read-only, 2026-11-09) |
|---|---|
| VpcId | `vpc-0bf6c331271c32c63` (internet gateway `igw-0f6be34a3f498aea2` attached) |
| PrivateSubnetIds | `subnet-0658fadc72965c170` (use1-az4), `subnet-0c2967202bd20389c` (use1-az2). Both route `0.0.0.0/0` to `nat-075bae8deb0e6975d`. Same subnets as tw0-service and the poller. Their Name tags say "public" but they are private. |
| EcsClusterName | `tmzai-cluster` |
| CloudFrontOriginFacingPrefixListId | `pl-3b927c52` (`com.amazonaws.global.cloudfront.origin-facing`) |
| ApiBaseUrl | `https://u0o3w9ciwh.execute-api.us-east-1.amazonaws.com` |
| ImageUri | Empty in phase 1, then `259270188737.dkr.ecr.us-east-1.amazonaws.com/streamwatch-next-ui@sha256:<digest>` |
| DesiredCount | `1` (`0` is the kill switch) |
| LoginRateLimit | `20` per IP per 5 minutes |
| ManagedRuleGroupMode | `count` first, then `block` after reviewing sampled requests |

**Outputs:** RepositoryUri, DistributionId, ApplicationUrl, LoadBalancerDnsName,
TargetGroupArn, WebAclArn, plus ServiceName and TaskDefinitionArn in phase 2.

## Deployment sequence

Each step needs separate approval.

0. **Prerequisites.**
   - The BLUE WO-343 rollout (migration, then API, then poller) is live and verified.
   - This template is committed and pushed.
   - Deploy in `us-east-1` (CloudFront-scope WAF requires it).
1. **Phase 1: edge, network and repository, with no service.**
   ```
   aws cloudformation create-change-set --region us-east-1 --stack-name streamwatch-next-ui \
     --change-set-name phase1 --change-set-type CREATE --capabilities CAPABILITY_IAM \
     --template-body file://infra/green-next-ui.yaml \
     --parameters ParameterKey=VpcId,ParameterValue=vpc-0bf6c331271c32c63 \
       'ParameterKey=PrivateSubnetIds,ParameterValue="subnet-0658fadc72965c170,subnet-0c2967202bd20389c"' \
       ParameterKey=EcsClusterName,ParameterValue=tmzai-cluster \
       ParameterKey=CloudFrontOriginFacingPrefixListId,ParameterValue=pl-3b927c52 \
       ParameterKey=ApiBaseUrl,ParameterValue=https://u0o3w9ciwh.execute-api.us-east-1.amazonaws.com
   aws cloudformation describe-change-set ...   # review: every action must be "Add"
   aws cloudformation execute-change-set ...
   ```
   The VPC origin and distribution can take about 15 minutes each. The first VPC
   origin creates the service-linked role `AWSServiceRoleForCloudFrontVPCOrigin`.
2. **Build and push the image** from the approved commit:
   ```
   docker build --platform linux/amd64 -t <RepositoryUri>:<git-sha> next-ui
   docker push <RepositoryUri>:<git-sha>
   aws ecr describe-images --repository-name streamwatch-next-ui --image-ids imageTag=<git-sha> \
     --query 'imageDetails[0].imageDigest'
   ```
   Check the scan-on-push findings before continuing.
3. **Phase 2: service.**
   - Create a change set of type `UPDATE`.
   - Set `ImageUri=<RepositoryUri>@sha256:<digest>` and `UsePreviousValue=true` for every other parameter.
   - Review it: expect Add TaskDefinition and Add Service only.
   - Execute it.
4. **Verify.**
   - Target is healthy.
   - `https://<ApplicationUrl>/api/health` returns 200.
   - `http://` redirects to `https://`.
   - An admin can sign in, and the `sw_session` cookie is `HttpOnly; Secure; SameSite=Lax`.
   - A non-admin gets 403 on roster routes.
   - The ALB DNS name resolves only to private 10.0.x addresses.
   - WAF metrics are flowing.
   - The Flutter distribution is unchanged.
5. **After about a week**, review WAF sampled requests, then update the stack with
   `ManagedRuleGroupMode=block`.

## Rollback

- **Failed deploy.** The ECS circuit breaker rolls back to the last healthy task
  definition on its own. A failed stack update is rolled back by CloudFormation.
- **Bad release.** Update the stack with the previous `ImageUri` digest. Images
  are immutable and the last 20 are kept.
- **Kill switch.** Set `DesiredCount=0`, or disable the distribution. Flutter is
  unaffected.
- **Remove.** Delete the stack. The ECR repository and log group are retained;
  delete them by hand if wanted. Nothing outside the stack depends on it.

## Estimated cost (us-east-1 list prices, 24×7)

| Item | Monthly |
|---|---|
| Fargate 0.5 vCPU / 1 GB × 1 | ~$18 |
| Internal ALB (hourly plus minimal LCU) | ~$17 |
| WAF: web ACL $5 + 4 rules × $1 + $0.60 per million requests | ~$9 |
| CloudFront for about 8 users (VPC origins have no extra charge) | <$1 |
| Logs, ECR storage, NAT data (NAT already exists) | ~$1–2 |
| **Total** | **≈ $45–47** |

## Known constraints

- **TLS version.** With the default `*.cloudfront.net` certificate, CloudFront's
  minimum viewer TLS version is fixed at TLSv1. Enforcing TLSv1.2 or later needs
  a custom domain and an ACM certificate.
- **CloudFront to ALB is HTTP.** This hop stays on the AWS network through the
  VPC origin. HTTPS to the ALB would also need a certificate for a domain.
- **ALB ingress.** It allows the CloudFront origin-facing prefix list (AWS
  option 1). After the VPC origin exists, it can be tightened to the
  service-managed `CloudFront-VPCOrigins-Service-SG` (AWS option 2), which can't
  be referenced before creation. The ALB has no public address in either case.
- **Login rate limit.** It is per client IP. Users behind one office NAT share
  the 20 attempts per 5 minutes, which is ample for about 8 users.
- **AWS managed common rule set.** It includes body-size and similar rules,
  which is why it starts in count mode.
- **No access logs.** CloudFront and ALB access logging are not enabled; both
  need an S3 bucket. WAF sampled requests and CloudWatch metrics are on.
- **Unavailable zone.** CloudFront VPC origins don't support use1-az3. The
  chosen subnets are in az4 and az2.
