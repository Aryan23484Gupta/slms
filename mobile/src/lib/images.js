import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // the API's limit for profile photos and logos
const MAX_SIDE = 1024;

/**
 * Opens the camera or the gallery and returns the picked image (already shrunk), or null when the
 * user cancels. Throws an Error with a readable message (permission refused, unreadable image...).
 */
export async function pickImage({ source = 'library', aspect = [1, 1], keepTransparency = false } = {}) {
  const options = { mediaTypes: ['images'], allowsEditing: true, aspect, quality: 0.8, exif: false };
  let result;
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Camera permission is off. Allow it in your phone settings, or choose from the gallery.');
    result = await ImagePicker.launchCameraAsync(options);
  } else {
    result = await ImagePicker.launchImageLibraryAsync(options);
  }
  if (result.canceled || !result.assets?.length) return null;
  return shrinkImage(result.assets[0], { keepTransparency });
}

/** Resizes to at most 1024 px and re-compresses so uploads stay small on slow connections. */
export async function shrinkImage(asset, { keepTransparency = false } = {}) {
  if (!asset || Platform.OS === 'web') return asset; // web assets carry a File; the browser handles it
  try {
    const context = ImageManipulator.manipulate(asset.uri);
    const longest = Math.max(asset.width || 0, asset.height || 0);
    if (longest > MAX_SIDE) context.resize(asset.width >= asset.height ? { width: MAX_SIDE } : { height: MAX_SIDE });
    const rendered = await context.renderAsync();
    // WEBP keeps logo transparency and is small; Android encodes it natively.
    const format = Platform.OS === 'android' ? SaveFormat.WEBP : keepTransparency ? SaveFormat.PNG : SaveFormat.JPEG;
    const saved = await rendered.saveAsync({ compress: 0.8, format });
    const ext = format === SaveFormat.WEBP ? 'webp' : format === SaveFormat.PNG ? 'png' : 'jpg';
    return { uri: saved.uri, width: saved.width, height: saved.height, fileName: `image.${ext}`, mimeType: `image/${ext === 'jpg' ? 'jpeg' : ext}` };
  } catch {
    return asset; // fall back to the picker's own (already compressed) file
  }
}

export const cameraAvailable = () => Platform.OS !== 'web';
