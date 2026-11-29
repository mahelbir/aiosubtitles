export function downloadFile({fileName, fileContent, contentType}) {
  const fileUrl = URL.createObjectURL(
    new Blob([fileContent], {type: contentType}),
  );
  const anchor = document.createElement('a');
  anchor.href = fileUrl;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(fileUrl));
}
