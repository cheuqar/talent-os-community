# Deploy Talent OS into your AWS account

This preview builds Talent OS on your workstation and prepares a CloudFormation **Create stack** link for your account. The stack runs the application on one private CPU instance. Recruiters connect through Session Manager and sign in to their own organization. They can use local evidence previews immediately after setup. An operator can separately enable a regional Bedrock model or connect an existing private Qwen service.

The release has local application, packaging, restore and security checks. End-to-end deployment, IAM, SSM connectivity, EC2 lifecycle and real Bedrock invocation still require acceptance in a customer test account. The measured self-host model is standard Qwen4-35B-A3B. Its availability as a direct Bedrock model varies with the AWS catalogue and has not been established in the benchmark account. [Model comparison](aws-delivery-plan.md)

| Customer supplies | Stack creates | Resources that can incur charges |
| --- | --- | --- |
| An AWS account, a private subnet with working outbound HTTPS, an existing private versioned release bucket and staff IAM access | One private x86 EC2 host, an encrypted 24 GiB root disk, a separate encrypted gp3 data volume (30 GiB by default), an instance role, security group and restricted tunnel document | EC2 compute, EBS and any snapshots, S3 release versions, and existing network infrastructure. An approved Bedrock request or a separately operated inference service has its own charges. |

## Prepare the release

1. Check out the trusted project revision. Install Node.js 24.24 or a later 24.x, Git and a trusted Docker builder with Linux amd64 build and load support. Run `npm ci`. The packager reads committed application sources at `HEAD`. Example data, local workspaces, CVs, recordings and environment files are excluded.
2. Install AWS CLI v2 and the Session Manager plugin. Select your intended commercial AWS account and Region, for example with `AWS_PROFILE`. Check your caller identity before staging. Choose a general-purpose S3 bucket you own in that Region. Enable versioning, use SSE-S3 default encryption and enable all four effective S3 Block Public Access settings. Scope access to your deployment identities. The host can fetch only its pinned artifact version. It has no customer KMS decrypt permission. [S3 Block Public Access](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html)
3. Select a subnet you own with DNS and a working HTTPS route to Systems Manager, SSM Messages, S3, Amazon Linux repositories, CloudFormation and, if selected, the regional Bedrock runtime. Supply that connectivity through your existing network. The stack requests a private address. The staging check confirms the subnet's account, state, VPC and Availability Zone. Test reachability separately. [Private Systems Manager networking](https://docs.aws.amazon.com/systems-manager/latest/userguide/setup-create-vpc.html)
4. Give the staging identity permission to inspect caller, bucket and subnet settings, validate the template, write releases under `talent-os/releases/` and read the staged objects and versions. A selected Bedrock ARN also requires catalogue read permission. The CloudFormation launch identity needs access to the private template version, the public Amazon Linux AMI parameter and permission to provision the listed resources, including IAM and passing the host role to EC2. Keep those rights with the deployment operator.

For a local bundle only, pick a new directory on a disk with room for the Docker build and image archive. This command uses Git and Docker and writes `app.tar`, `template.yaml` and `manifest.json`.

```sh
npm run aws:launch -- --bundle-only ../talent-os-release
```

To stage the committed revision and generate the launch link, substitute your bucket and subnet.

```sh
npm run aws:launch -- --region us-east-1 --bucket YOUR_PRIVATE_BUCKET --subnet YOUR_SUBNET_ID
```

The command validates the template, uploads two immutable, checksum-verified S3 versions and prints the source commit, template digest, archive digest, image ID and console link. Existing matching versions can be reused. Keep the link within your deployment team. Open it in the intended AWS account, compare the prefilled values with the build output, review costs and IAM, then choose **Create stack**. AWS console parameters are editable. Each launch stays pinned to both S3 versions even if another release is staged. S3 storage starts at upload. [AWS quick-create links](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/cfn-console-create-stacks-quick-create-links.html)

| Optional setting | When to use it |
| --- | --- |
| `--stack-name NAME` | Use a distinct stack for a customer installation or a restore rehearsal. |
| `--bedrock-model-arn ARN` | Enable one already authorized regional foundation model. Preflight checks its catalogue entry for on-demand streaming. Validate model access, Converse support, credit eligibility and cost separately. Leaving this blank keeps Bedrock out of the menu and IAM policy. |
| `--private-gpu-ip PRIVATE_IPV4` | Open outbound TCP 8000 to one existing private GPU address. Standard outbound HTTPS is already available. Set the private provider separately after setup. |
| `DataVolumeGiB`, `RestoreSnapshotId` | In the AWS console select capacity or restore a compatible encrypted data snapshot. Use the original volume size for a restore. |

## First sign-in

Wait for `CREATE_COMPLETE`. The stack has tested the web process and prepared storage. For a new installation the web service is still offline while the operator creates its first account. Copy `InstanceId` and `StaffSessionDocument` from **Outputs**.

```sh
aws ssm start-session --region YOUR_REGION --target YOUR_INSTANCE_ID
sudo /usr/local/sbin/talent-admin
```

Enter and confirm a unique 16–256 character password at the terminal. The account is `manager`, its workspace is `agency`, and the web service starts after initialization. Create individual accounts with `sudo /usr/local/sbin/talent-admin user CONSULTANT_ID "Consultant Name"`. Use `sudo /usr/local/sbin/talent-admin grant CONSULTANT_ID opening OPENING_ID manage` for a specific assignment. Confidential openings require a direct grant. [Workspace administration](workspaces.md)

If the session drops after the first manager password was saved, reconnect as an operator and run `sudo /usr/local/sbin/talent-admin resume-initial`. Enter that same password. The helper verifies the original installation, the manager and the data volume before activating the service. If setup never saved a manager and the volume is empty, run the ordinary first setup again. If a partial database remains or verification fails, preserve that volume offline and provision a fresh stack. A restored snapshot follows the reconciliation procedure below.

Grant recruiters permission to start sessions only against this instance using this stack's **StaffSessionDocument**. Restrict resume and terminate to their own sessions. Keep interactive shells, general forwarding documents and permission to modify the stack with administrators. From a recruiter's workstation run the following command, opening a separate terminal for each active tunnel. For PowerShell, supply the equivalent JSON using your CLI's JSON-file syntax.

```sh
aws ssm start-session --region YOUR_REGION --target YOUR_INSTANCE_ID \
  --document-name YOUR_STAFF_SESSION_DOCUMENT --parameters '{"localPortNumber":["4387"]}'
```

Open [the sign-in page](http://127.0.0.1:4387) in a separate browser profile for each installation. If another installation is already on that port, choose a different local port such as `4388` and use that address. The remote port stays fixed. Sign out of Talent OS before closing the SSM tunnel. The application verifies organization access separately from AWS sign-in. [Session Manager access controls](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-getting-started-restrict-access.html)

## Select an inference service

**Bedrock.** The runtime uses temporary credentials from the EC2 instance role, the selected regional endpoint and one streaming attempt. Recruiters preview the authorized evidence, choose the provider/model and approve the request. Changing the destination requires new approval. Availability in a model catalogue alone establishes neither entitlement nor an applicable credit. The container uses host networking for loopback and IMDSv2, so treat the host, image and attached instance role as one trust boundary. [Assistant providers](assistant.md)

**Existing private GPU.** Supply a reachable private IP running an OpenAI-compatible `/v1` service. Prefer HTTPS with a certificate valid for that IP and trusted by the image. For port 8000 set the IP at launch, or have the network administrator authorize that single destination later. Use `sudoedit /etc/talent-os/provider.env` in an administrator session. Keep ownership `root:root` and mode `0600`. Enter Docker environment entries without quotes, one per line, put any required `QWEN_API_KEY` in this file, then run `sudo systemctl restart talent-os`. Remove the Bedrock entries when retiring that provider and remove its IAM permission on the subsequent replacement stack.

```dotenv
QWEN_BASE_URL=https://10.0.2.20/v1
QWEN_MODEL=Qwen/Qwen4-35B-A3B
```

**Interview audio on AWS.** Staff can record through the loopback tunnel, upload and play recordings, and enter or review transcript turns. The reference image omits the Python speech worker and model files, so automatic transcription and speaker grouping are unavailable in this deployment. Bedrock and private Qwen endpoints supply text inference. To use automatic transcription today, run the local installation with the speech worker on the same machine as the Talent OS server. [Local interview audio setup](interviews.md#optional-local-speech-models)

## Backup, upgrade and restore

1. Record the stack's data volume ID, Availability Zone and volume size. Stop all writers, including the web service with `sudo systemctl stop talent-os`. From the operator shell run `sudo sync` and `sudo umount /srv/talent-os`. In EC2 create an encrypted EBS snapshot of the **data volume**. Wait for completion and record the snapshot ID. To resume the existing installation, mount `/srv/talent-os` and start the service. [EBS snapshots](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-creating-snapshot.html)
2. For an upgrade or restore, launch a **new stack** using the selected release, snapshot and original data volume size. Use the last known working release for rollback. A change to the existing host's launch data can stop service until a compatible replacement is deployed. Avoid an in-place CloudFormation upgrade. For a cutover, keep the old instance quiesced until the replacement is accepted.
3. Restoration keeps the service offline, runs database checks and clears saved sessions, including dormant workspaces. Before reopening, use your private change records to reconcile revocations, departures and recording withdrawals since the snapshot. Run these commands in the new operator SSM shell. Apply grants and revocations before disabling the affected account. Each withdrawal requires an authorized opening manager's password and the current interview version.

   ```sh
   sudo /usr/local/sbin/talent-admin reconcile WORKSPACE revoke USER opening OPENING_ID
   sudo /usr/local/sbin/talent-admin reconcile WORKSPACE disable USER
   sudo /usr/local/sbin/talent-admin reconcile WORKSPACE withdraw MANAGER INTERVIEW_ID VERSION
   ```

4. Resolve blocked handovers and access or retention discrepancies while the restored service is offline. If completion requires other changes, use a reconciled copy in a fresh restore. Record withdrawal receipts privately. Run `sudo /usr/local/sbin/talent-admin approve-restore` once ready. Reauthenticate through the restricted staff tunnel and verify allowed and denied access, consent and record integrity before switching recruiters over.

Deleting a stack removes its instance, root disk and stack-managed role and session document. The data volume has both deletion and replacement retention. Review retained volumes after failed creation, replacement and deletion. Snapshots, existing network infrastructure and staged S3 versions have independent lifecycles. Check customer retention requirements before deleting any copies. A stopped instance continues to retain billable storage. [CloudFormation retention](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-deletionpolicy.html) · [EC2 stop and start](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/Stop_Start.html)
