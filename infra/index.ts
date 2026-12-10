import * as pulumi from "@pulumi/pulumi";
import * as digitalocean from "@pulumi/digitalocean";
import * as onepassword from "@1password/pulumi-onepassword";
import * as std from "@pulumi/std";
import { join } from "path";
import { readFileSync } from "fs";

// pulumi
const root = pulumi.getRootDirectory();

// 1password constants
const homelabVaultName = "homelab-deploy";
const doTokenName = "digitalocean-token";

// digitalocean constants
const fedoraCoreOSURL =
  "https://builds.coreos.fedoraproject.org/prod/streams/stable/builds/45.20261118.3.1/x86_64/fedora-coreos-45.20261118.3.1-digitalocean.x86_64.qcow2.gz";
const primaryRegion = digitalocean.Region.TOR1;
const eccKey =
  "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOxN58yRjg+8PNAcgCQzM26K9LLf8nH4J1PEqzXLGhQ5";

type DOSecrets = {
  doToken: string;
};

const getDOSecrets = async (): Promise<DOSecrets> => {
  const homelabVault = await onepassword.getVault({ name: homelabVaultName });
  const doTokenItem = await onepassword.getItem({
    vault: homelabVault.uuid,
    title: doTokenName,
  });

  return {
    doToken: doTokenItem.password,
  };
};

const digitaloceanResources = async (_config: pulumi.Config) => {
  const secrets = await getDOSecrets();
  const provider = new digitalocean.Provider("do-tor1", {
    token: secrets.doToken,
  });
  const opts = { provider };

  const coreos = new digitalocean.CustomImage(
    "fedora-coreos",
    {
      name: "fedora-coreos",
      url: fedoraCoreOSURL,
      distribution: "Unknown OS",
      regions: [primaryRegion],
    },
    opts,
  );
  //   const coreos = await digitalocean.getImage({
  //     name: "fedora-coreos-45.20261118.3.1-digitalocean.x86_64",
  //   }, opts)

  const ellipticCurveKey = new digitalocean.SshKey(
    "ed25519-key",
    {
      name: "ed25519-key",
      publicKey: eccKey,
    },
    opts,
  );

  const ignitionConfig = readFileSync(
    join(root, "userdata/bianchidotdev.ign"),
    "utf8",
  );

  const bianchidotdevServer = new digitalocean.Droplet(
    "bianchidotdev",
    {
      image: coreos.id,
      name: "bianchidotdev",
      region: primaryRegion,
      size: digitalocean.DropletSlug.DropletS1VCPU1GB_INTEL,
      backups: true,
      backupPolicy: {
        plan: "weekly",
        weekday: "SUN",
        hour: 4,
      },
      sshKeys: [ellipticCurveKey.fingerprint],
      userData: ignitionConfig,
    },
    { ...opts, ignoreChanges: ["userData"] },
  );

  const serverFirewall = new digitalocean.Firewall(
    "bianchidotdev",
    {
      name: "only-http-https",
      dropletIds: [bianchidotdevServer.id.apply((id) => Number(id))],
      inboundRules: [
        {
          protocol: "tcp",
          portRange: "80",
          sourceAddresses: ["0.0.0.0/0", "::/0"],
        },
        {
          protocol: "tcp",
          portRange: "443",
          sourceAddresses: ["0.0.0.0/0", "::/0"],
        },
        {
          protocol: "udp",
          portRange: "443",
          sourceAddresses: ["0.0.0.0/0", "::/0"],
        },
        {
          protocol: "icmp",
          sourceAddresses: ["0.0.0.0/0", "::/0"],
        },
      ],
      outboundRules: [
        {
          protocol: "tcp",
          portRange: "53",
          destinationAddresses: ["0.0.0.0/0", "::/0"],
        },
        {
          protocol: "udp",
          portRange: "53",
          destinationAddresses: ["0.0.0.0/0", "::/0"],
        },
        {
          protocol: "icmp",
          destinationAddresses: ["0.0.0.0/0", "::/0"],
        },
        {
          protocol: "tcp",
          portRange: "80",
          destinationAddresses: ["0.0.0.0/0", "::/0"],
        },
        {
          protocol: "tcp",
          portRange: "443",
          destinationAddresses: ["0.0.0.0/0", "::/0"],
        },
        {
          protocol: "udp",
          portRange: "443",
          destinationAddresses: ["0.0.0.0/0", "::/0"],
        },
      ],
    },
    opts,
  );

  const project = new digitalocean.Project(
    "bianchidotdev",
    {
      name: "bianchidotdev",
      description: "All resources for bianchi.dev",
      isDefault: true,
      environment: "Production",
      resources: [bianchidotdevServer.dropletUrn],
    },
    opts,
  );
};

const config = new pulumi.Config();
digitaloceanResources(config);
