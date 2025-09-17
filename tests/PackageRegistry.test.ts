import { describe, it, expect, beforeEach } from "vitest";
import { bufferCV, stringUtf8CV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_HASH = 101;
const ERR_DUPLICATE_PACKAGE = 102;
const ERR_PACKAGE_NOT_FOUND = 103;
const ERR_INVALID_DESCRIPTION = 104;
const ERR_INVALID_REQUIREMENTS = 105;
const ERR_INVALID_STATUS = 106;
const ERR_INVALID_DELIVERY_FEE = 108;
const ERR_INVALID_LOCATION = 109;
const ERR_INVALID_MAX_WEIGHT = 110;
const ERR_INVALID_AUTHORITY = 111;
const ERR_AUTHORITY_NOT_SET = 112;
const ERR_MAX_PACKAGES_EXCEEDED = 113;
const ERR_INVALID_CURRENCY = 114;
const ERR_INVALID_UPDATE_PARAM = 115;

interface Package {
  packageHash: Buffer;
  sender: string;
  description: string;
  requirements: string;
  registeredAt: number;
  status: string;
  deliveryFee: number;
  origin: string;
  destination: string;
  maxWeight: number;
  currency: string;
}

interface PackageUpdate {
  updateDescription: string;
  updateRequirements: string;
  updateTimestamp: number;
  updater: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class PackageRegistryMock {
  state: {
    nextPackageId: number;
    maxPackages: number;
    registrationFee: number;
    authorityContract: string | null;
    packages: Map<number, Package>;
    packagesByHash: Map<string, number>;
    packageUpdates: Map<number, PackageUpdate>;
  } = {
    nextPackageId: 0,
    maxPackages: 10000,
    registrationFee: 500,
    authorityContract: null,
    packages: new Map(),
    packagesByHash: new Map(),
    packageUpdates: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  authorities: Set<string> = new Set(["ST1TEST"]);
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  reset(): void {
    this.state = {
      nextPackageId: 0,
      maxPackages: 10000,
      registrationFee: 500,
      authorityContract: null,
      packages: new Map(),
      packagesByHash: new Map(),
      packageUpdates: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.authorities = new Set(["ST1TEST"]);
    this.stxTransfers = [];
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") return { ok: false, value: ERR_INVALID_AUTHORITY };
    if (this.state.authorityContract !== null) return { ok: false, value: ERR_AUTHORITY_NOT_SET };
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setRegistrationFee(newFee: number): Result<boolean> {
    if (newFee < 0) return { ok: false, value: ERR_INVALID_UPDATE_PARAM };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_SET };
    this.state.registrationFee = newFee;
    return { ok: true, value: true };
  }

  registerPackage(
    packageHash: Buffer,
    description: string,
    requirements: string,
    deliveryFee: number,
    origin: string,
    destination: string,
    maxWeight: number,
    currency: string
  ): Result<number> {
    if (this.state.nextPackageId >= this.state.maxPackages) return { ok: false, value: ERR_MAX_PACKAGES_EXCEEDED };
    if (packageHash.length === 0) return { ok: false, value: ERR_INVALID_HASH };
    if (description.length === 0 || description.length > 256) return { ok: false, value: ERR_INVALID_DESCRIPTION };
    if (requirements.length > 512) return { ok: false, value: ERR_INVALID_REQUIREMENTS };
    if (deliveryFee < 0) return { ok: false, value: ERR_INVALID_DELIVERY_FEE };
    if (origin.length === 0 || origin.length > 100 || destination.length === 0 || destination.length > 100) {
      return { ok: false, value: ERR_INVALID_LOCATION };
    }
    if (maxWeight <= 0) return { ok: false, value: ERR_INVALID_MAX_WEIGHT };
    if (!["STX", "USD", "BTC"].includes(currency)) return { ok: false, value: ERR_INVALID_CURRENCY };
    if (this.state.packagesByHash.has(packageHash.toString("hex"))) return { ok: false, value: ERR_DUPLICATE_PACKAGE };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_SET };
    if (!this.authorities.has(this.caller)) return { ok: false, value: ERR_NOT_AUTHORIZED };

    this.stxTransfers.push({ amount: this.state.registrationFee, from: this.caller, to: this.state.authorityContract });
    const id = this.state.nextPackageId;
    const packageData: Package = {
      packageHash,
      sender: this.caller,
      description,
      requirements,
      registeredAt: this.blockHeight,
      status: "pending",
      deliveryFee,
      origin,
      destination,
      maxWeight,
      currency,
    };
    this.state.packages.set(id, packageData);
    this.state.packagesByHash.set(packageHash.toString("hex"), id);
    this.state.nextPackageId++;
    return { ok: true, value: id };
  }

  updatePackage(id: number, updateDescription: string, updateRequirements: string): Result<boolean> {
    const pkg = this.state.packages.get(id);
    if (!pkg) return { ok: false, value: ERR_PACKAGE_NOT_FOUND };
    if (pkg.sender !== this.caller) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (updateDescription.length === 0 || updateDescription.length > 256) return { ok: false, value: ERR_INVALID_DESCRIPTION };
    if (updateRequirements.length > 512) return { ok: false, value: ERR_INVALID_REQUIREMENTS };

    const updated: Package = { ...pkg, description: updateDescription, requirements: updateRequirements, registeredAt: this.blockHeight };
    this.state.packages.set(id, updated);
    this.state.packageUpdates.set(id, {
      updateDescription,
      updateRequirements,
      updateTimestamp: this.blockHeight,
      updater: this.caller,
    });
    return { ok: true, value: true };
  }

  updatePackageStatus(id: number, newStatus: string): Result<boolean> {
    const pkg = this.state.packages.get(id);
    if (!pkg) return { ok: false, value: ERR_PACKAGE_NOT_FOUND };
    if (pkg.sender !== this.caller) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (!["pending", "active", "completed"].includes(newStatus)) return { ok: false, value: ERR_INVALID_STATUS };

    const updated: Package = { ...pkg, status: newStatus, registeredAt: this.blockHeight };
    this.state.packages.set(id, updated);
    return { ok: true, value: true };
  }

  getPackage(id: number): Package | null {
    return this.state.packages.get(id) || null;
  }

  getPackageCount(): Result<number> {
    return { ok: true, value: this.state.nextPackageId };
  }

  isPackageRegistered(packageHash: Buffer): Result<boolean> {
    return { ok: true, value: this.state.packagesByHash.has(packageHash.toString("hex")) };
  }
}

describe("PackageRegistry", () => {
  let contract: PackageRegistryMock;

  beforeEach(() => {
    contract = new PackageRegistryMock();
    contract.reset();
  });

  it("registers a package successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const packageHash = Buffer.from("a".repeat(32), "hex");
    const result = contract.registerPackage(packageHash, "Package 1", "Fragile", 1000, "CityA", "CityB", 5000, "STX");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const pkg = contract.getPackage(0);
    expect(pkg?.packageHash).toEqual(packageHash);
    expect(pkg?.description).toBe("Package 1");
    expect(pkg?.requirements).toBe("Fragile");
    expect(pkg?.deliveryFee).toBe(1000);
    expect(pkg?.origin).toBe("CityA");
    expect(pkg?.destination).toBe("CityB");
    expect(pkg?.maxWeight).toBe(5000);
    expect(pkg?.currency).toBe("STX");
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2TEST" }]);
  });

  it("rejects duplicate package hash", () => {
    contract.setAuthorityContract("ST2TEST");
    const packageHash = Buffer.from("a".repeat(32), "hex");
    contract.registerPackage(packageHash, "Package 1", "Fragile", 1000, "CityA", "CityB", 5000, "STX");
    const result = contract.registerPackage(packageHash, "Package 2", "Handle with care", 2000, "CityX", "CityY", 6000, "USD");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_DUPLICATE_PACKAGE);
  });

  it("rejects non-authorized caller", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.caller = "ST3FAKE";
    contract.authorities = new Set();
    const packageHash = Buffer.from("a".repeat(32), "hex");
    const result = contract.registerPackage(packageHash, "Package 1", "Fragile", 1000, "CityA", "CityB", 5000, "STX");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects registration without authority contract", () => {
    const packageHash = Buffer.from("a".repeat(32), "hex");
    const result = contract.registerPackage(packageHash, "Package 1", "Fragile", 1000, "CityA", "CityB", 5000, "STX");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_SET);
  });

  it("rejects invalid package hash", () => {
    contract.setAuthorityContract("ST2TEST");
    const packageHash = Buffer.from("");
    const result = contract.registerPackage(packageHash, "Package 1", "Fragile", 1000, "CityA", "CityB", 5000, "STX");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_HASH);
  });

  it("rejects invalid description", () => {
    contract.setAuthorityContract("ST2TEST");
    const packageHash = Buffer.from("a".repeat(32), "hex");
    const result = contract.registerPackage(packageHash, "", "Fragile", 1000, "CityA", "CityB", 5000, "STX");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DESCRIPTION);
  });

  it("updates package successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const packageHash = Buffer.from("a".repeat(32), "hex");
    contract.registerPackage(packageHash, "Package 1", "Fragile", 1000, "CityA", "CityB", 5000, "STX");
    const result = contract.updatePackage(0, "Updated Package", "Handle with care");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const pkg = contract.getPackage(0);
    expect(pkg?.description).toBe("Updated Package");
    expect(pkg?.requirements).toBe("Handle with care");
    const update = contract.state.packageUpdates.get(0);
    expect(update?.updateDescription).toBe("Updated Package");
    expect(update?.updateRequirements).toBe("Handle with care");
  });

  it("rejects update for non-existent package", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.updatePackage(99, "Updated Package", "Handle with care");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PACKAGE_NOT_FOUND);
  });

  it("updates package status successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const packageHash = Buffer.from("a".repeat(32), "hex");
    contract.registerPackage(packageHash, "Package 1", "Fragile", 1000, "CityA", "CityB", 5000, "STX");
    const result = contract.updatePackageStatus(0, "active");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    const pkg = contract.getPackage(0);
    expect(pkg?.status).toBe("active");
  });

  it("rejects invalid status update", () => {
    contract.setAuthorityContract("ST2TEST");
    const packageHash = Buffer.from("a".repeat(32), "hex");
    contract.registerPackage(packageHash, "Package 1", "Fragile", 1000, "CityA", "CityB", 5000, "STX");
    const result = contract.updatePackageStatus(0, "invalid");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATUS);
  });

  it("sets registration fee successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setRegistrationFee(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.registrationFee).toBe(1000);
  });

  it("checks package existence correctly", () => {
    contract.setAuthorityContract("ST2TEST");
    const packageHash = Buffer.from("a".repeat(32), "hex");
    contract.registerPackage(packageHash, "Package 1", "Fragile", 1000, "CityA", "CityB", 5000, "STX");
    const result = contract.isPackageRegistered(packageHash);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
  });
});