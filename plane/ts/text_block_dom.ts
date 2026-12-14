/** 文字表示に使うDOMとスタイル。 */


export function makeCssClass(){
    const styles = [
`.tex_div {
    position: absolute;
    display: inline-block;
    background-color: transparent;
    cursor: move;
    user-select: none;
}`
    ,
`.selectable_tex {
    position: absolute;
    display: inline-block;
    background-color: transparent;
    cursor: pointer;
    user-select: none;
}`
    ];

    for(const style of styles){
        const tex_style = document.createElement('style');
        tex_style.innerHTML = style;

        document.getElementsByTagName('head')[0].appendChild(tex_style);
    }
}

export function removeDiv(){
    for(const class_name of [ "tex_div", "selectable_tex" ]){
        const tex_divs = Array.from(document.body.getElementsByClassName(class_name)) as HTMLDivElement[];
        tex_divs.forEach(x => x.remove());
    }
}
