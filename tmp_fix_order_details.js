const fs = require('fs');
const p = 'E:/sanduta.art/src/app/admin/orders/OrderDetails.tsx';
let text = fs.readFileSync(p, 'utf8');
const old = `  const loadOrder = async () => {
    setIsLoading(true);
    const result = await getOrder((await params).id);
    if (result.success) {
      setOrder(result.data);
    } else {
      toast.error('Eroare la încărcare: ' + result.error);
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadOrder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [(await params).id]);

  if (isLoading) {
`;
const replacement = `  const loadOrder = useCallback(async () => {
    setIsLoading(true);
    const result = await getOrder(id);
    if (result.success) {
      setOrder(result.data);
    } else {
      toast.error('Eroare la încărcare: ' + result.error);
    }
    setIsLoading(false);
  }, [getOrder, id]);

  useEffect(() => {
    void loadOrder();
  }, [id, getOrder, loadOrder]);

  if (isLoading) {
`;
if (!text.includes(old)) {
  console.log('OLD_NOT_FOUND');
  const idx = text.indexOf('const loadOrder');
  console.log(JSON.stringify(text.slice(idx, idx + 1500)));
  process.exit(1);
}
text = text.replace(old, replacement);
fs.writeFileSync(p, text, 'utf8');
console.log('patched');
