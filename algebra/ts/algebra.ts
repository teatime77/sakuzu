
import { makeAdd } from "./algebra_util.js";

import { App, Term, ConstNum } from '@parser';

import { MyError, assert, range } from '@i18n';


export async function transpose(root : App, term : Term, add_to_end : boolean = true){
    assert(root.isEq() && root.args.length == 2);

    const origin_idx = range(2).find(i => root.args[i].includesTerm(term))!;
    assert(origin_idx != undefined);

    const destination_idx = 1 - origin_idx;
    
    const [origin, destination] = [origin_idx, destination_idx].map(i => root.args[i]);

    if(origin == term){
        root.setArg(ConstNum.zero(), origin_idx);
    }
    else if(origin.isAdd()){
        assert(term.parent == origin);
        term.remArg();
    }
    else{
        throw new MyError();
    }

    term.changeSign();
    
    if(destination.isAdd()){
        const add = destination as App;
        if(add_to_end){
            add.addArg(term);
        }
        else{
            add.insArg(term, 0);
        }
    }
    else {

        const args = (add_to_end ? [destination, term] : [term, destination])
        const add = makeAdd(args);
        root.setArg(add, destination_idx);
    }
}
