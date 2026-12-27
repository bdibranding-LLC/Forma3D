// Formats a model can be added in. GLB and OBJ are stored as they are.
// VRM and USD files are converted to GLB once, when they are added.
const USD = /\.(usdz|usda|usdc|usd)$/i, VRM = /\.vrm$/i
export const modelFiles = '.glb,.obj,.vrm,.usdz,.usda,.usdc,.usd'
export const converted = name => USD.test(name) || VRM.test(name)
export const storedName = name => converted(name) ? name.replace(/\.[^.]+$/, '') + '.glb' : name

export async function convertModel(file) {
  if (!converted(file.name)) return file
  if (file.size > 200 * 1024 ** 2) throw Error('Choose a file under 200 MB.')
  const input = new Uint8Array(await file.arrayBuffer())
  let bytes, missing = 0
  if (VRM.test(file.name)) bytes = (await import('./vrm.js')).vrmToGLB(input)
  else ({ bytes, missing } = await (await import('./usd.js')).usdToGLB(input))
  const result = new File([bytes], storedName(file.name), { type: 'model/gltf-binary', lastModified: file.lastModified })
  result.missingPictures = missing
  return result
}
