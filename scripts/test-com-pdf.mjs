const work = "6bae0ead-8b36-11f1-910d-01aa75ed71a1";
const rdf = await (await fetch(`https://publications.europa.eu/resource/cellar/${work}/rdf/object/full`, { headers: { Accept: "application/rdf+xml" } })).text();
const items = [...rdf.matchAll(/manifestation_has_item[^>]*resource="([^"]+)"/g)];
console.log("items count", items.length);
for (const m of items.slice(0,5)) {
  const item = m[1];
  const pdf = `${item}?format=pdf`;
  const r = await fetch(pdf, { method: "HEAD", redirect: "follow" });
  console.log(item.split("/").slice(-2).join("/"), r.status, r.headers.get("content-type"));
}

// sameAs for COM number
const sameAs = [...rdf.matchAll(/sameAs[^>]*resource="([^"]+)"/g)];
console.log("sameAs:", sameAs.map(m=>m[1].split("/").pop()));
