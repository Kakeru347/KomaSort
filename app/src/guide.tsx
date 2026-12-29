import text from "./guide.txt";
import folder from "./guide-images/folder.webp";
import scan from "./guide-images/scan.webp";
import rating from "./guide-images/rating.webp";
import output from "./guide-images/output.webp";
import cache from "./guide-images/cache.webp";
import remove from "./guide-images/delete.webp";
const images: Record<string, {src:string; alt:string; width:number; height:number}[]> = {
  "2": [{src:folder,width:142,height:37,alt:"フォルダーを選択ボタン"},{src:scan,width:117,height:37,alt:"読込条件を確認した後に押す、保存してスキャンボタン"}],
  "3": [{src:rating,width:224,height:128,alt:"未評価・採用・保留・除外の評価ボタンと、星評価の操作欄"}],
  "4": [{src:output,width:590,height:39,alt:"出力方式の初期選択は原本のコピー"}],
  "6": [{src:cache,width:155,height:37,alt:"評価を残してキャッシュのみ削除するボタン"},{src:remove,width:142,height:37,alt:"登録と評価を削除するセッションを削除ボタン。元の写真は残ります"}],
};
export function Guide() {
  return <div className="guide-text">{text.split(/(?=^\d+\. )/m).map(part=><section key={part.split("\n")[0]}>
    <div className="guide-copy">{part}</div>
    {images[part[0]]?.map(image=><figure className="guide-figure" key={image.src}>
      <img src={image.src} alt={image.alt} width={image.width} height={image.height} loading="lazy" decoding="async" />
    </figure>)}
  </section>)}</div>;
}
