function formatOrderCustomerCode(orderId) {
  const token = String(orderId || "").trim()
    .replace(/^ord(?:er)?[-_]/i, "")
    .replace(/[^a-z0-9]/gi, "")
    .slice(-8)
    .toUpperCase();
  return token ? `OS-${token}` : "";
}
