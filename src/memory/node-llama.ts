export async function importNodeLlamaCpp() {
  const moduleName = "node-llama-cpp";
  return import(moduleName);
}
