# AWS hosting and model comparison

**Status on 12 December 2026.** Qwen4-35B-A3B FP8 on a private GPU is the measured self-hosted option. The Bedrock comparison and customer deployment described here are planned. The project will record each result before advertising support or publishing a launch button. [Current recruiting benchmark](benchmarks/recruiter-workflows.md)

The comparison target is the standard upstream `Qwen/Qwen4-35B-A3B` release. On 12 December the AWS Qwen catalogue listed Qwen3 variants. Neither the ordinary Qwen4 model nor a matching inference profile appeared in the 17 regions where the test account could read the native catalogue. The Qwen4-35B-A3B Marketplace listing uses a third-party quantization on a customer-funded SageMaker endpoint. The benchmark remains available for a future comparison when the standard model has a callable Bedrock ID. [Upstream model](https://huggingface.co/Qwen/Qwen4-35B-A3B) · [Bedrock Qwen model cards](https://docs.aws.amazon.com/bedrock/latest/userguide/model-cards-qwen.html) · [AWS Marketplace listing](https://aws.amazon.com/marketplace/pp/prodview-fm4xocohbyqde)

## Qualify the Bedrock model

Verify the publisher, standard model ID or ARN, revision, region and serving mode. Check invocation access in the intended account and the credit's eligible services separately. While the native Bedrock model is unavailable, use the validated self-hosted checkpoint for work that needs live inference. Stop the benchmark GPU when that work is complete. Keep account identifiers, billing evidence and private model ARNs in the operator's workspace. [Bedrock model availability](https://docs.aws.amazon.com/bedrock/latest/userguide/models-region-compatibility.html) · [AWS credit details](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/useconsolidatedbilling-credits.html)

Before generating new answers, freeze the application revision, fictional records, questions, sharing approvals and scoring rubric. Run both providers against the same version. Record different model or quantization revisions, generation settings and unsupported options. Pair and mask the resulting answers for the reviewer.

| What to compare | What the recruiter experiences |
| --- | --- |
| Practical quality by language and workflow | A useful, neutral next question in English or Hong Kong Traditional Chinese. Include client intake, candidate evidence, interview preparation, reviewed speech and placement. |
| Evidence and access | An exact, accessible source for each factual claim. A job requirement and a candidate's own account stay distinct. Withdrawn consent, changed records and restricted openings are respected. |
| Reliability and latency | Frequency of missing or rejected answers, first text and completed-response percentiles, including two concurrent recruiters. |
| Cost | Per-conversation cost for expected use and idle cost. Record gross charges and any credits applied separately. |

Adopt Bedrock as the default only when the exact deployment is callable, credit eligibility is established for the paid comparison, and paired results support a comparable recruiter experience. Investigate any new cross-organization disclosure, attribution error or material language regression before switching. Publish observed differences and sample limitations. Keep the self-hosting instructions available.

## Customer-owned one-click deployment

The intended entry point is an AWS CloudFormation quick-create link to an immutable release template. The customer reviews region, resources, IAM permissions and expected recurring charges in their account. Use a versioned application artifact with a verified digest. The release process must publish the exact template and artifact referenced by the link. [CloudFormation quick-create links](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/cfn-console-create-stacks-quick-create-links.html)

- Run the web application on an ordinary EC2 instance. Use Bedrock for text inference under an instance role scoped to the selected model or inference profile and its permitted destinations. Keep model inference compute out of the default stack. Document supported regions and prerequisites before the customer submits.
- Keep recruiting records and the SQLite database on separate encrypted EBS storage. Define retention for replacement, rollback and deletion. Test restore and show the customer which retained resources still incur charges. [EBS encryption](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-encryption.html) · [CloudFormation retention](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-deletionpolicy.html)
- Keep the reference installation private. Use Systems Manager for administrator access. Document the access path for actual recruiters and test it in a customer VPC. Any shared web entry point requires TLS and organization-scoped application login. Use IMDSv2, a dedicated application user and temporary role credentials. Give each installation its own first-use administrator credential. [Systems Manager access](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager.html) · [EC2 instance metadata](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/configuring-instance-metadata-service.html)
- Support switching after launch to a customer-managed private GPU endpoint. The customer supplies reachability and credentials through server-side configuration. Keep the existing evidence preview, per-request consent and provider selection. Keep interview audio processing and text inference as distinct deployment options.

## Release acceptance

Deploy into an approved test account from the exact launch link. Exercise first sign-in, organization isolation, evidence approval, model invocation, restart, stack update, failed update, backup restore and teardown. Record residual resources and charges. Before release, have an independent security reviewer trace browser and deployment inputs into subprocesses, shell scripts, filesystem operations and network destinations. Review IAM scope, credential handling, tenant and recording access, and source-artifact provenance. Resolve findings and get an independent recheck against the release commit. Keep the security review and live deployment results distinct from template validation.
